import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { assertContract } from '../src/platform/contracts.js';
import { SPEECH, discuss, notScored, scored, startDebateAi, transcriptOf } from './debate-ai.js';
import { GROUP, debating, key } from './debate-people.js';
import { until } from './helpers.js';
import { startAccounts } from './people.js';

const REQUEST = `req_${'c'.repeat(32)}`;
let ai;
let app;
let steps;
beforeAll(async () => {
  ai = await startDebateAi();
  app = await startAccounts(7, {
    limits: { otp_per_ip_hour: 10_000 },
    lifecycle: { available_modes: ['group'] },
    daily: { group: 50 },
    voices: ['voice-one', 'voice-two'],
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
const three = { ...GROUP, config: { ...GROUP.config, rounds: 3 } };
const room = async (person, id) => (await person.get(`/debates/${id}/room`)).data;
const when = (person, id, check) =>
  until(async () => {
    const now = await room(person, id);
    return check(now) && now;
  });
const myTurn = ({ live }) => live?.group?.next === 'user';
const opened = async (person, setup = three) => {
  const { id } = await steps.running(person, setup);
  await when(person, id, myTurn);
  return id;
};
const say = (person, id, content = SPEECH, extra = {}) =>
  person.post(`/debates/${id}/turns`, { input_type: 'text', content, ...extra }, key());
const pass = (person, id, reason = 'pass') => person.post(`/debates/${id}/pass`, { reason });
const hand = (person, id, raised = true) => person.post(`/debates/${id}/hand`, { raised });
const asked = (id) => ai.to('/group/next').filter(({ body }) => body.debate_id === id);
const names = ({ turns }) => turns.map(({ participant }) => participant);
const set = (id, changes) => table('debates').updateOne({ _id: id }, { $set: changes });
const longAgo = () => new Date(Date.now() - 200_000).toISOString();
/** Something said, and everything that follows it. */
const contribute = async (person, id, content, extra) => {
  const { turns } = await room(person, id);
  const answer = await say(person, id, content, extra);
  expect(answer.status).toBe(201);
  return when(person, id, (now) => now.turns.length > turns.length + 1 && (myTurn(now) || now.live.phase === 'over'));
};
/** The next agent waits until `go` is called. */
const holding = () => {
  const waiting = [];
  ai.answers.group = (call) =>
    discuss({ ...call, pause: (speaker) => new Promise((resolve) => waiting.push({ speaker, go: resolve })) });
  return {
    next: () => until(() => waiting.shift()),
    free() {
      ai.answers.group = discuss;
      for (const { go } of waiting) go();
    },
  };
};

describe('Journey 5: a GROUP discussion from the welcome to the report', () => {
  test('opening, three rounds, a closing summary, one closing line each, a report', async () => {
    const person = await app.person();
    const id = await opened(person);
    const start = await room(person, id);
    assertContract('debate-snapshot', start);
    expect(names(start)).toEqual(['moderator', 'agent_a', 'agent_b']);
    expect(start.live).toMatchObject({ phase: 'rounds', rounds: 3, voice_available: false });
    const left = Date.parse(start.live.group.window_ends_at) - Date.parse(start.server_time);
    expect(left).toBeGreaterThan(80_000);
    expect(left).toBeLessThanOrEqual(90_000);

    const first = await contribute(person, id, SPEECH, { mentions: ['agent_a'] });
    expect(names(first).slice(3)).toEqual(['user', 'agent_a', 'agent_b']);
    expect(first.turns[4].reply_to_turn_id).toBe(first.turns[3].id);
    const theirs = first.turns.at(-1);
    const second = await contribute(person, id, SPEECH, { reply_to_turn_id: theirs.id, quote: 'of agent_b' });
    expect(second.turns[6]).toMatchObject({ reply_to_turn_id: theirs.id, quote: 'of agent_b' });
    assertContract('group-next-request', asked(id).at(-1).body);
    expect(asked(id).at(-1).body.event.reply_to).toEqual({
      turn_id: theirs.id,
      speaker: 'agent_b',
      quote: 'of agent_b',
    });
    expect(JSON.stringify(asked(id).map(({ body }) => body))).not.toMatch(/Asha|example\.com/);

    const third = await contribute(person, id);
    expect(third.live).toMatchObject({ phase: 'closing', round: 3 });
    expect((await say(person, id, 'x'.repeat(501))).status).toBe(400);
    expect((await say(person, id, 'In short: it is worth it.')).data.turn.is_closing).toBe(true);
    const done = await when(person, id, ({ debate }) => debate.status === 'completed');
    expect(names(done).slice(-3)).toEqual(['user', 'agent_b', 'agent_a']);
    expect(done.live).toMatchObject({ phase: 'over', group: { next: null, window_ends_at: null } });

    const report = (await person.get(`/debates/${id}/evaluation`)).data;
    assertContract('evaluation-view', report);
    expect(report.discussion.contributions).toBe(4);
    expect(report.discussion.moved[0]).toMatchObject({
      turn_id: first.turns[3].id,
      responses: [{ turn_id: first.turns[4].id, participant: 'agent_a' }],
    });
    const labels = ai
      .to('/evaluate')
      .at(-1)
      .body.turns.map((turn) => turn.id);
    expect(labels.filter((label) => label.startsWith('U'))).toHaveLength(4);
    const calls = await table('usage_events').find({ debate_id: id, purpose: 'discussion' }).toArray();
    expect(calls).toHaveLength(10); // Two in the opening, two in each round, two at the end.
    expect(calls.every(({ status }) => status === 'succeeded')).toBe(true);
    expect((await table('debates').findOne({ _id: id })).live_state.spent_tokens).toBe(10_000);
  });

  test('fewer than two contributions: no score, and an honest summary (GROUP-11)', async () => {
    const person = await app.person();
    const id = await opened(person);
    await contribute(person, id);
    ai.answers.evaluate = ({ mode }) => notScored(mode, 'too_few_turns');
    await steps.act(person, 'end', (await room(person, id)).debate);
    await when(person, id, ({ debate }) => debate.status === 'completed');
    ai.answers.evaluate = ({ mode }) => scored(mode);
    const report = (await person.get(`/debates/${id}/evaluation`)).data;
    assertContract('evaluation-view', report);
    expect(report).toMatchObject({ status: 'not_scored', reason: 'too_few_turns', overall: null });
    expect(report.discussion.contributions).toBe(1);
    expect(report.discussion.points.map(({ participant }) => participant)).toEqual(
      expect.arrayContaining(['user', 'agent_a', 'agent_b']),
    );
  });
});

describe('the floor', () => {
  test('a hand raised while Agent A writes: the person is next, not Agent B (GROUP-02)', async () => {
    const person = await app.person();
    const id = await opened(person);
    const hold = holding();
    await say(person, id, SPEECH, { mentions: ['agent_a'] });
    const agentA = await hold.next();
    const busy = await when(person, id, ({ live }) => live.group.next === 'agent_a');
    expect(busy.live.group.window_ends_at).toBeNull();
    expect((await say(person, id)).error.code).toBe('NOT_YOUR_TURN');
    const up = await hand(person, id);
    assertContract('debate-snapshot', up.data);
    expect(up.data.live.group.hand_raised).toBe(true);
    agentA.go();
    const mine = await when(person, id, myTurn);
    hold.free();
    expect(names(mine).slice(3)).toEqual(['user', 'agent_a']);
    expect(mine.live.group.hand_raised).toBe(false);
    const next = await contribute(person, id, 'And one more reason for it.');
    expect(names(next).slice(5, 7)).toEqual(['user', 'agent_b']);
  });

  test('a hand that is lowered in time changes nothing', async () => {
    const person = await app.person();
    const id = await opened(person);
    const hold = holding();
    await say(person, id);
    const one = await hold.next();
    await hand(person, id);
    expect((await hand(person, id, false)).data.live.group.hand_raised).toBe(false);
    one.go();
    (await hold.next()).go();
    hold.free();
    const now = await when(person, id, myTurn);
    expect(names(now).slice(3)).toEqual(['user', 'agent_b', 'agent_a']);
  });

  test('the second pass in a row brings a question from the moderator and asks no agent (GROUP-07)', async () => {
    const person = await app.person();
    const id = await opened(person);
    expect((await pass(person, id)).status).toBe(200);
    const once = await when(person, id, (now) => myTurn(now) && now.live.group.passes === 1);
    expect(names(once).slice(3)).toHaveLength(2);
    const before = await table('usage_events').countDocuments({ debate_id: id });
    await pass(person, id);
    const twice = await when(person, id, (now) => myTurn(now) && now.live.group.passes === 2);
    expect(names(twice).slice(5)).toEqual(['moderator']);
    expect(await table('usage_events').countDocuments({ debate_id: id })).toBe(before);
  });

  test('time up is a pass that the server checks, and two tabs say it once', async () => {
    const person = await app.person();
    const id = await opened(person);
    expect((await pass(person, id, 'time_up')).error.code).toBe('NOT_YOUR_TURN');
    const count = asked(id).length;
    await set(id, { 'live_state.window_ends_at': longAgo() });
    const both = await Promise.all([pass(person, id, 'time_up'), pass(person, id, 'time_up')]);
    expect(both.some(({ status }) => status === 200)).toBe(true);
    await when(person, id, (now) => myTurn(now) && now.live.group.passes === 1);
    expect(asked(id)).toHaveLength(count + 1);
  });

  test('More time gives half as much again', async () => {
    const person = await app.person();
    await person.patch('/users/me/settings', { accessibility: { more_time: true } });
    const id = await opened(person);
    const { live, server_time } = await room(person, id);
    expect(Date.parse(live.group.window_ends_at) - Date.parse(server_time)).toBeGreaterThan(125_000);
  });

  test('only an agent of this debate can be answered, with words it said (GROUP-05)', async () => {
    const person = await app.person();
    const id = await opened(person);
    const { turns } = await room(person, id);
    const other = await app.person();
    const theirs = (await room(other, await opened(other))).turns[1].id;
    const tries = [
      { reply_to_turn_id: theirs },
      { reply_to_turn_id: turns[0].id },
      { reply_to_turn_id: turns[1].id, quote: 'I never said this' },
    ];
    for (const extra of tries) expect((await say(person, id, SPEECH, extra)).error.code).toBe('VALIDATION_ERROR');
    expect((await room(person, id)).turns).toHaveLength(3);
  });

  test("somebody else's discussion answers 404 everywhere", async () => {
    const person = await app.person();
    const id = await opened(person);
    const [{ id: turnId }] = (await room(person, id)).turns;
    const stranger = await app.person();
    const answers = await Promise.all([
      hand(stranger, id),
      pass(stranger, id),
      say(stranger, id),
      stranger.get(`/debates/${id}/room`),
      stranger.get(`/debates/${id}/turns`),
      stranger.get(`/debates/${id}/evaluation`),
      stranger.post(`/debates/${id}/turns/${turnId}/send`),
      stranger.post(`/debates/${id}/turns/${turnId}/discard`),
      stranger.post(`/debates/${id}/turns/${turnId}/retry`),
    ]);
    expect(answers.map(({ status }) => status)).toEqual(Array(9).fill(404));
  });
});

describe('an empty room costs nothing (GROUP-08)', () => {
  test('after three quiet minutes the timer pauses the discussion instead of asking an agent', async () => {
    const person = await app.person();
    const id = await opened(person);
    const calls = asked(id).length;
    const spent = await table('usage_events').countDocuments({ debate_id: id });
    await set(id, { 'live_state.window_ends_at': longAgo(), 'live_state.user_active_at': longAgo() });
    const answer = await pass(person, id, 'time_up');
    expect(answer.data.debate.status).toBe('paused');
    await container().sweepRooms(REQUEST);
    await container().discussions.run({ id, requestId: REQUEST, signal: AbortSignal.timeout(5000) });
    expect(asked(id)).toHaveLength(calls);
    expect(await table('usage_events').countDocuments({ debate_id: id })).toBe(spent);
    await steps.act(person, 'resume', answer.data.debate);
    const back = await room(person, id);
    expect(back.live.group).toMatchObject({ next: 'user', passes: 0 });
    expect(Date.parse(back.live.group.window_ends_at)).toBeGreaterThan(Date.now() + 80_000);
  });

  test('the sweeper pauses a room whose page is gone', async () => {
    const person = await app.person();
    const id = await opened(person);
    const calls = asked(id).length;
    await container().sweepRooms(REQUEST);
    expect((await room(person, id)).debate.status).toBe('active');
    await set(id, { 'live_state.user_active_at': longAgo() });
    await container().sweepRooms(REQUEST);
    expect((await room(person, id)).debate.status).toBe('paused');
    expect(asked(id)).toHaveLength(calls);
  });

  test('a step that waits when nobody is there is not asked, and goes on after the return', async () => {
    const person = await app.person();
    const id = await opened(person);
    const event = { type: 'pass', reason: 'pass' };
    const step = { id: `stp_${'d'.repeat(32)}`, at: new Date().toISOString(), event };
    await set(id, { 'live_state.step': step, 'live_state.user_active_at': longAgo() });
    const calls = asked(id).length;
    await container().discussions.run({ id, requestId: REQUEST, signal: AbortSignal.timeout(5000) });
    const resting = await room(person, id);
    expect(resting.debate.status).toBe('paused');
    expect(asked(id)).toHaveLength(calls);
    await steps.act(person, 'resume', resting.debate);
    await when(person, id, (now) => myTurn(now) && now.live.group.passes === 1);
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
    await when(person, id, ({ turns }) => turns.at(-1).state === 'waiting_for_user');
    return data.turn.id;
  };
  test('what was heard waits for the person, who corrects it and sends it (GROUP-06)', async () => {
    const person = await app.person();
    const id = await opened(person);
    const calls = asked(id).length;
    const turnId = await speak(person, id);
    expect(asked(id)).toHaveLength(calls);
    expect((await pass(person, id)).error.code).toBe('TURN_IN_PROGRESS');
    const send = (content) => person.post(`/debates/${id}/turns/${turnId}/send`, content ? { content } : {});
    const text = 'Free buses would help people who cannot pay for a car.';
    expect((await send(text)).data).toMatchObject({ state: 'completed' });
    const now = await when(person, id, myTurn);
    expect(now.turns.find((turn) => turn.id === turnId).content).toBe(text);
    expect(asked(id)[calls].body.event).toMatchObject({ type: 'user_turn', text });
    const kept = await table('transcripts').findOne({ turn_id: turnId });
    expect(kept.original_text).toBe(transcriptOf().transcript.text);
    expect(kept.corrected_text).toBe(text);
    expect(kept.change_ratio).toBeGreaterThan(0.5);
  });

  test('sending twice says it once, and throwing it away opens the window again', async () => {
    const person = await app.person();
    const id = await opened(person);
    const first = await speak(person, id);
    expect((await person.post(`/debates/${id}/turns/${first}/discard`)).status).toBe(200);
    expect((await room(person, id)).live.group.next).toBe('user');
    const second = await speak(person, id);
    await Promise.all([1, 2].map(() => person.post(`/debates/${id}/turns/${second}/send`)));
    const now = await when(person, id, (state) => myTurn(state) && names(state).length > 5);
    expect(names(now).slice(-2)).toEqual(['agent_b', 'agent_a']);
    expect((await table('debate_turns').findOne({ _id: first })).state).toBe('cancelled');
    expect(asked(id)).toHaveLength(2);
  });

  test('agent voices are off until they are asked for, and then two different ones (GROUP-10)', async () => {
    const person = await app.person();
    const quiet = await opened(person);
    expect(asked(quiet)[0].body.voices).toBeNull();
    const other = await app.person();
    const id = await opened(other, { ...three, config: { rounds: 3, agent_voice: true } });
    expect(asked(id)[0].body.voices).toEqual({ agent_a: 'voice-one', agent_b: 'voice-two', speed: 1 });
    const now = await when(other, id, ({ turns }) => turns[2].audio_status === 'ready');
    assertContract('debate-snapshot', now);
    expect(now.live.voice_available).toBe(true);
    expect(now.turns.map(({ audio_status }) => audio_status)).toEqual(['none', 'ready', 'ready']);
  });
});

describe('when something breaks', () => {
  const broken = async function* () {
    yield { type: 'error', code: 'LLM_FAILED', retryable: false };
  };
  const failing = async (person) => {
    const id = await opened(person);
    ai.answers.group = broken;
    await say(person, id);
    await until(async () => (await table('debates').findOne({ _id: id })).live_state.step);
    await container().discussions.fail(id, 'LLM_FAILED');
    ai.answers.group = discuss;
    const now = await when(person, id, ({ turns }) => turns.at(-1).state === 'failed');
    assertContract('debate-snapshot', now);
    return { id, turn: now.turns.at(-1) };
  };
  test('what was said stays, and only the answer is tried again', async () => {
    const person = await app.person();
    const { id, turn } = await failing(person);
    expect((await person.post(`/debates/${id}/turns/${turn.id}/retry`)).status).toBe(200);
    const now = await when(person, id, myTurn);
    const said = now.turns.filter(({ state }) => ['ready', 'completed'].includes(state));
    expect(said.map(({ participant }) => participant).slice(3)).toEqual(['user', 'agent_b', 'agent_a']);
  });

  test('or the person raises a hand and goes on without the answer', async () => {
    const person = await app.person();
    const { id } = await failing(person);
    await hand(person, id);
    await when(person, id, myTurn);
    await contribute(person, id, 'Let me say it in another way.');
  });

  test('a job that runs again goes on after the message that was saved (JOB-04)', async () => {
    const person = await app.person();
    const id = await opened(person);
    let tries = 0;
    ai.answers.group = async function* (call) {
      tries += 1;
      for await (const line of discuss(call)) {
        if (tries === 1 && line.type === 'stage' && line.speaker === 'agent_a') {
          yield { type: 'error', code: 'PROVIDER_TIMEOUT', retryable: true };
          return;
        }
        yield line;
      }
    };
    await say(person, id);
    const now = await when(person, id, myTurn);
    ai.answers.group = discuss;
    expect(tries).toBe(2);
    expect(now.turns.filter(({ participant }) => participant === 'agent_b')).toHaveLength(2);
    expect(new Set(now.turns.map(({ content }) => content)).size).toBe(now.turns.length);
  });

  test('ending while an agent writes: nothing is added afterwards', async () => {
    const person = await app.person();
    const id = await opened(person);
    const hold = holding();
    await say(person, id);
    const agent = await hold.next();
    await steps.act(person, 'end', (await room(person, id)).debate);
    agent.go();
    hold.free();
    const done = await when(person, id, ({ debate }) => debate.status === 'completed');
    expect(names(done).slice(3)).toEqual(['user']);
  });

  test('nearly out of tokens or out of time: this round is the last one (CTX-02)', async () => {
    const person = await app.person();
    const id = await opened(person);
    await set(id, { 'live_state.spent_tokens': 72_000 });
    const now = await contribute(person, id);
    expect(now.live.phase).toBe('closing');
    const other = await app.person();
    const late = await opened(other);
    await set(late, { 'live_state.ends_at': longAgo() });
    expect((await contribute(other, late)).live.phase).toBe('closing');
  });

  test('deleting a discussion also deletes the memory that Python keeps', async () => {
    const person = await app.person();
    const id = await opened(person);
    const { data } = await steps.act(person, 'cancel', (await room(person, id)).debate);
    await person.del(`/debates/${data.id}`);
    await steps.force(id, { deleted_at: new Date(Date.now() - 60_000) });
    await container().sweepDebates(REQUEST);
    expect(ai.to(`/threads/${id}`)).toMatchObject([{ method: 'DELETE', signed: true }]);
  });
});
