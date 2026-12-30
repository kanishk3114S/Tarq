import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { join } from '../src/modules/rooms/join-audio.js';
import { assertContract } from '../src/platform/contracts.js';
import { withOpenModes } from '../src/platform/product-config.js';
import { REPLY, SPEECH, silence, startDebateAi, transcriptOf } from './debate-ai.js';
import { DUO, debating, key } from './debate-people.js';
import { readEvents, until } from './helpers.js';
import { startAccounts } from './people.js';

const REQUEST = `req_${'b'.repeat(32)}`;
const VOICE = 'fake-voice';
let ai;
let app;
let steps;
beforeAll(async () => {
  ai = await startDebateAi();
  app = await startAccounts(11, {
    limits: { otp_per_ip_hour: 10_000 },
    lifecycle: { available_modes: ['duo'] },
    daily: { duo: 50 },
    voices: [VOICE],
    env: { AI_SERVICE_URL: ai.url },
  });
  steps = debating(app);
});
afterAll(async () => {
  await app.stop();
  await ai.close();
});
const table = (name) => app.db.collection(name);
const container = () => app.worker.container;
const three = { ...DUO, config: { ...DUO.config, rounds: 3 } };
const spoken = { ...three, input_mode: 'voice', config: { ...three.config, voice: VOICE } };
const room = async (person, id) => (await person.get(`/debates/${id}/room`)).data;
const when = (person, id, test) =>
  until(async () => {
    const now = await room(person, id);
    return test(now) && now;
  });
const opened = async (person, setup = three) => {
  const { id } = await steps.running(person, setup);
  await when(person, id, ({ live }) => live.phase === 'rounds');
  return id;
};
const say = (person, id, content = SPEECH, extra = {}) =>
  person.post(`/debates/${id}/turns`, { input_type: 'text', content, ...extra }, key());
const round = async (person, id, number, content) => {
  const answer = await say(person, id, content);
  expect(answer.status).toBe(201);
  return when(person, id, ({ live }) => live.round === number);
};
const usageOf = (id, where = {}) =>
  table('usage_events')
    .find({ debate_id: id, ...where })
    .toArray();

describe('Journey 4: a DUO debate from opening to report', () => {
  test('one opening, one answer per round, a closing statement without a reply, then the report', async () => {
    const person = await app.person();
    const id = await opened(person);
    const start = await room(person, id);
    assertContract('debate-snapshot', start);
    expect(start.turns).toMatchObject([
      { participant: 'opponent', round: 0, state: 'ready', content: REPLY.join(' ') },
    ]);
    expect(start.live).toMatchObject({ round: 0, rounds: 3, offer: null, voice_available: false });

    await round(person, id, 1);
    await round(person, id, 2);
    const last = await round(person, id, 3);
    expect(last.live.phase).toBe('closing');
    expect(last.turns.filter(({ participant }) => participant === 'opponent')).toHaveLength(4);
    const closing = await say(person, id, 'That is why schools should start later.');
    expect(closing.data.turn).toMatchObject({ is_closing: true, round: null, state: 'completed' });
    const done = await when(person, id, ({ debate }) => debate.status === 'completed');
    expect(done.turns.at(-1).participant).toBe('user'); // The opponent never has the last word.
    expect(done.evaluation.status).toBe('ready');
    expect(done.live.phase).toBe('over');

    const calls = await usageOf(id, { purpose: 'opponent' });
    expect(calls).toHaveLength(4); // Exactly one call for each answer.
    expect(calls.every(({ calls: n, status }) => n === 1 && status === 'succeeded')).toBe(true);
    const sent = ai.to('/evaluate').at(-1).body;
    expect(sent.turns.map((turn) => turn.id)).toEqual(['O1', 'U1', 'O2', 'U2', 'O3', 'U3', 'O4', 'U4']);
    expect(sent.turns.filter((turn) => turn.participant === 'context')).toHaveLength(4);
  });

  test('the opponent is given the words, the memory and what was said before', async () => {
    const person = await app.person();
    const id = await opened(person);
    await round(person, id, 1, 'Because tired pupils learn less.');
    const open = ai.to('/duo/open').at(-1).body;
    assertContract('duo-open-request', open);
    const turn = ai.to('/duo/turn').at(-1).body;
    assertContract('duo-turn-request', turn);
    expect(turn).toMatchObject({ user_side: 'for', round: 1, user_text: 'Because tired pupils learn less.' });
    expect(turn.recent_turns).toEqual([{ participant: 'opponent', round: 0, text: REPLY.join(' ') }]);
    expect(turn.ledger.summary).toBe('Round 0.');
    expect(JSON.stringify(turn)).not.toMatch(/Asha|example\.com/);
  });
});

describe('voice', () => {
  const speak = async (person, id) => {
    const bytes = randomBytes(3000);
    const body = {
      input_type: 'voice',
      mime_type: 'audio/webm',
      size_bytes: bytes.length,
      duration_ms: 9000,
      checksum: createHash('sha256').update(bytes).digest('hex'),
    };
    const { data } = await person.post(`/debates/${id}/turns`, body, key());
    await fetch(data.upload.url, { method: 'PUT', headers: data.upload.headers, body: bytes });
    await person.post(`/debates/${id}/turns/${data.turn.id}/submit`);
    return data.turn.id;
  };
  test('speech in, words first, then sentences to listen to with a signed address (FLOW-02)', async () => {
    const person = await app.person();
    const id = await opened(person, { ...spoken, keep_audio: true });
    const turnId = await speak(person, id);
    const now = await when(
      person,
      id,
      ({ turns }) => turns.at(-1).round === 1 && turns.at(-1).audio_status === 'ready',
    );
    assertContract('debate-snapshot', now);
    expect(now.turns.find((turn) => turn.id === turnId)).toMatchObject({ content: SPEECH, state: 'completed' });
    const { audio } = now.turns.at(-1);
    expect(audio).toHaveLength(REPLY.length);
    expect(new URL(audio[0].url).origin).toBe(app.context.config.apiOrigin);
    const url = audio[0].url.replace(app.context.config.apiOrigin, new URL(app.base).origin);
    const heard = await fetch(url);
    expect([heard.status, heard.headers.get('content-type')]).toEqual([200, 'audio/wav']);
    expect((await fetch(url.replace(/.$/, (last) => (last === 'a' ? 'b' : 'a')))).status).toBe(404);
    expect((await fetch(url.replace('/audio/0', '/audio/1'))).status).toBe(404);
    expect((await fetch(url.replace(/\?.*/, ''))).status).toBe(404);
    // The address belongs to this debate, not only to this turn.
    expect((await fetch(url.replace(/dbt_\w+/, `dbt_${'0'.repeat(32)}`))).status).toBe(404);
    const kept = await until(() => table('recordings').findOne({ debate_id: id, kind: 'ai_reply' }));
    expect(app.storage.objects.has(kept.object_key)).toBe(true);
  });

  test('no voice is no reason to lose an answer, and it is not bought twice (TURN-04)', async () => {
    const person = await app.person();
    const id = await opened(person, spoken);
    const usual = ai.answers.duo;
    ai.answers.duo = (call) => [
      ...usual(call).filter(({ type }) => type !== 'audio' && type !== 'done'),
      { type: 'audio.unavailable' },
      { type: 'done' },
    ];
    await say(person, id);
    const now = await when(
      person,
      id,
      ({ turns }) => turns.at(-1).round === 1 && turns.at(-1).audio_status === 'unavailable',
    );
    ai.answers.duo = usual;
    expect(now.turns.at(-1)).toMatchObject({ state: 'ready', content: REPLY.join(' ') });
    expect(await usageOf(id, { purpose: 'opponent' })).toHaveLength(2);
    await round(person, id, 2);
  });

  test('silence fails only this turn, and typing takes over (DUO-14)', async () => {
    const person = await app.person();
    const id = await opened(person, spoken);
    ai.answers.transcribe = silence;
    const turnId = await speak(person, id);
    await when(person, id, ({ turns }) => turns.some((turn) => turn.id === turnId && turn.state === 'failed'));
    ai.answers.transcribe = () => transcriptOf();
    await round(person, id, 1);
  });

  test('sentences become one file', () => {
    const part = (byte) => {
      const head = Buffer.alloc(44);
      head.write('RIFF', 0);
      head.write('data', 36);
      return Buffer.concat([head, Buffer.from([byte, byte])]);
    };
    const joined = join([part(1), part(2)], 'audio/wav');
    expect(joined.length).toBe(48);
    expect(joined.readUInt32LE(40)).toBe(4);
    expect(join([part(1), Buffer.from('nothing')], 'audio/wav')).toBeNull();
    expect(join([part(1)], 'audio/ogg')).toBeNull();
  });
});

describe('whose turn it is', () => {
  test('there is nobody to choose from: names and quotes belong to GROUP', async () => {
    const person = await app.person();
    const id = await opened(person);
    expect((await say(person, id, SPEECH, { mentions: ['agent_a'] })).error.code).toBe('VALIDATION_ERROR');
    expect((await person.post(`/debates/${id}/pass`, { reason: 'pass' })).error.code).toBe('DEBATE_STATE_CONFLICT');
    expect((await person.post(`/debates/${id}/hand`, { raised: true })).error.code).toBe('DEBATE_STATE_CONFLICT');
  });

  test('nobody interrupts the opponent, and two turns at once become one (TURN-01)', async () => {
    const person = await app.person();
    const id = await opened(person);
    const usual = ai.answers.duo;
    let go;
    ai.answers.duo = async (call) => {
      await new Promise((resolve) => {
        go = resolve;
      });
      return usual(call);
    };
    const both = await Promise.all([say(person, id), say(person, id)]);
    expect(both.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect((await say(person, id)).error.code).toBe('TURN_IN_PROGRESS');
    await until(() => go);
    ai.answers.duo = usual;
    go();
    const now = await when(person, id, ({ live }) => live.round === 1);
    expect(now.turns).toHaveLength(3);
  });

  test('two turns off the topic bring an offer, and easier means easier (DUO-06)', async () => {
    const person = await app.person();
    const id = await opened(person);
    expect((await person.post(`/debates/${id}/easier`)).error.code).toBe('DEBATE_STATE_CONFLICT');
    await round(person, id, 1, 'Nice weather today.');
    const second = await round(person, id, 2, 'The weather, again.');
    expect(second.live.offer).toBe('end_or_easier');
    const easier = await person.post(`/debates/${id}/easier`);
    expect(easier.data.difficulty).toBe('beginner');
    expect((await room(person, id)).live.offer).toBeNull();
  });

  test('when the time is up, the next words are the closing statement', async () => {
    const person = await app.person();
    const id = await opened(person);
    await round(person, id, 1);
    await table('debates').updateOne({ _id: id }, { $set: { 'live_state.ends_at': new Date(0).toISOString() } });
    expect((await say(person, id)).data.turn.is_closing).toBe(true);
    await when(person, id, ({ debate }) => debate.status === 'completed');
  });

  test('a pause does not use up the time', async () => {
    const person = await app.person();
    const id = await opened(person);
    const { live, debate } = await room(person, id);
    const { data: paused } = await steps.act(person, 'pause', debate);
    await table('debates').updateOne({ _id: id }, { $set: { last_activity_at: new Date(Date.now() - 600_000) } });
    await steps.act(person, 'resume', paused);
    const later = (await room(person, id)).live;
    expect(Date.parse(later.ends_at) - Date.parse(live.ends_at)).toBeGreaterThan(590_000);
  });
});

describe('when something breaks (PRD 39)', () => {
  const breakIt = (id) =>
    table('debate_turns').findOne({ debate_id: id, state: 'generating_response', participant: 'opponent' });
  test('no answer: the words stay, and only the answer is tried again (DUO-17, TURN-03)', async () => {
    const person = await app.person();
    const id = await opened(person);
    const usual = ai.answers.duo;
    ai.answers.duo = () => [{ type: 'error', code: 'LLM_FAILED', retryable: true }];
    await say(person, id);
    const waiting = await until(() => breakIt(id));
    await until(async () => (await usageOf(id, { purpose: 'opponent', status: 'failed' })).length > 0);
    await container().replies.fail(waiting._id, 'LLM_FAILED');
    const broken = await when(person, id, ({ turns }) => turns.at(-1).state === 'failed');
    assertContract('debate-snapshot', broken);
    expect(broken.turns.at(-1)).toMatchObject({ failed_stage: 'llm', error_code: 'LLM_FAILED', retryable: true });
    expect(broken.turns.at(-2)).toMatchObject({ content: SPEECH, state: 'completed' });
    ai.answers.duo = usual;
    const retried = await person.post(`/debates/${id}/turns/${waiting._id}/retry`);
    expect(retried.status).toBe(200);
    const fixed = await when(person, id, ({ live }) => live.round === 1);
    expect(fixed.turns).toHaveLength(3);
  });

  test('other words instead of waiting for the lost answer', async () => {
    const person = await app.person();
    const id = await opened(person);
    const usual = ai.answers.duo;
    ai.answers.duo = () => [{ type: 'error', code: 'LLM_FAILED', retryable: false }];
    await say(person, id);
    const waiting = await until(() => breakIt(id));
    await container().replies.fail(waiting._id, 'LLM_FAILED');
    ai.answers.duo = usual;
    const now = await round(person, id, 1, 'Another way to say it.');
    expect(now.turns.map(({ participant }) => participant)).toEqual(['opponent', 'user', 'user', 'opponent']);
  });

  test('an answer that broke off half way is taken back before the next try', async () => {
    const person = await app.person();
    const id = await opened(person);
    const usual = ai.answers.duo;
    let tries = 0;
    ai.answers.duo = (call) => {
      tries += 1;
      if (tries > 1) return usual(call);
      return [
        { type: 'reply.sentence', index: 0, text: 'Half an answer.' },
        { type: 'error', code: 'PROVIDER_TIMEOUT', retryable: true },
      ];
    };
    const now = await round(person, id, 1);
    ai.answers.duo = usual;
    expect(now.turns.at(-1).content).toBe(REPLY.join(' '));
    const events = await container().events.after(id, '0-0');
    expect(events.some(({ event, data }) => event === 'reply.replace' && data.text === '')).toBe(true);
  });

  test('a job that runs again after its answer was saved buys nothing (JOB-04)', async () => {
    const person = await app.person();
    const id = await opened(person);
    const now = await round(person, id, 1);
    const before = ai.calls.length;
    const run = { id: now.turns.at(-1).id, requestId: REQUEST, signal: AbortSignal.timeout(5000) };
    await container().replies.run(run);
    expect(ai.calls).toHaveLength(before);
    expect(await room(person, id)).toMatchObject({ live: { round: 1 } });
  });

  test('a turn whose worker died is closed by the sweeper (TURN-06)', async () => {
    const person = await app.person();
    const id = await opened(person);
    const [reply] = (await room(person, id)).turns;
    // The room opens before the job's last write, which would make the turn look new again.
    await until(async () => (await table('debate_turns').findOne({ _id: reply.id }))?.stage_timings);
    const old = { state: 'generating_response', updated_at: new Date(Date.now() - 600_000) };
    await table('debate_turns').updateOne({ _id: reply.id }, { $set: old });
    await container().sweepRooms(REQUEST);
    expect((await room(person, id)).turns[0]).toMatchObject({ state: 'failed', retryable: true });
  });

  test('ending while the opponent thinks: the report covers what was said', async () => {
    const person = await app.person();
    const id = await opened(person);
    const usual = ai.answers.duo;
    let go;
    ai.answers.duo = async (call) => {
      await new Promise((resolve) => {
        go = resolve;
      });
      return usual(call);
    };
    await say(person, id);
    await until(() => go);
    const { debate } = await room(person, id);
    await steps.act(person, 'end', debate);
    ai.answers.duo = usual;
    go();
    const done = await when(person, id, ({ debate: now }) => now.status === 'completed');
    expect(done.turns.map(({ participant }) => participant)).toEqual(['opponent', 'user']);
  });

  test('coming back restores the exact state, with what happened meanwhile (DUO-16)', async () => {
    const person = await app.person();
    const id = await opened(person);
    const listen = (who, stop, lastEventId) =>
      readEvents(`${app.base}/debates/${id}/events`, {
        headers: { authorization: `Bearer ${who.state.token}` },
        stop,
        lastEventId,
      });
    const { events: before } = await listen(person, (events) => events.length === 1);
    expect(before[0].event).toBe('state');
    assertContract('debate-snapshot', before[0].data);
    await round(person, id, 1);
    const { events: after } = await listen(person, (events) => events.length === 4, before[0].id);
    expect(after.map(({ event }) => event)).toEqual(['turn.stage', 'reply.delta', 'reply.delta', 'turn.ready']);
    const stranger = await app.person();
    expect((await listen(stranger)).response.status).toBe(404);
  });
});

test('deleting a debate also deletes the memory that Python keeps', async () => {
  const person = await app.person();
  const id = await opened(person);
  const { debate } = await room(person, id);
  const { data } = await steps.act(person, 'cancel', debate);
  await person.del(`/debates/${data.id}`);
  await steps.force(id, { deleted_at: new Date(Date.now() - 60_000) });
  await container().sweepDebates(REQUEST);
  expect(ai.to(`/threads/${id}`)).toMatchObject([{ method: 'DELETE', signed: true }]);
  expect(await table('debate_turns').countDocuments({ debate_id: id })).toBe(0);
});

test('a mode is opened on one computer without opening it for everybody', () => {
  const product = { limits: { lifecycle: { available_modes: [], undo_seconds: 10 } } };
  expect(withOpenModes(product, ['duo']).limits.lifecycle).toEqual({ available_modes: ['duo'], undo_seconds: 10 });
  expect(product.limits.lifecycle.available_modes).toEqual([]);
});
