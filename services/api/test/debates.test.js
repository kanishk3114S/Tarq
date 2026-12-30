import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { inTransaction } from '../src/platform/db.js';
import { assertContract } from '../src/platform/contracts.js';
import { createDebateRepository } from '../src/modules/debates/repository.js';
import { createLifecycle } from '../src/modules/debates/lifecycle.js';
import { STATES, canMove } from '../src/modules/debates/states.js';
import { createSweeper } from '../src/modules/debates/sweeper.js';
import { DUO, GROUP, SOLO, debating, key } from './debate-people.js';
import { silent } from './helpers.js';
import { startAccounts } from './people.js';

let app;
let steps;
let debates;
let lifecycle;
const REQUEST = 'req_test_debates_0001';
beforeAll(async () => {
  app = await startAccounts(13, {
    limits: { otp_per_ip_hour: 10_000 },
    lifecycle: { available_modes: ['solo', 'group'] },
    daily: { solo: 5 },
  });
  steps = debating(app);
  debates = createDebateRepository(app.db.useDb(app.db.name));
  lifecycle = createLifecycle({ db: app.db, debates, logger: silent });
});
afterAll(() => app.stop());
const row = (id) => app.db.collection('debates').findOne({ _id: id });
const quota = async (person) => (await person.get('/users/me/quota')).data.solo;

describe('a draft (PRD 13)', () => {
  test.each([
    ['SOLO', SOLO],
    ['DUO', DUO],
    ['GROUP', GROUP],
  ])('%s is saved with all its choices', async (_name, setup) => {
    const person = await app.person();
    const debate = await steps.draft(person, setup);
    assertContract('debate', debate);
    expect(debate).toMatchObject({ ...setup, status: 'draft', version: 1, available: setup.mode !== 'duo' });
    expect((await person.get(`/debates/${debate.id}`)).data).toEqual(debate);
    const events = await debates.events(debate.id);
    expect(events.map(({ type, to, actor }) => [type, to, actor])).toEqual([['created', 'draft', 'user']]);
  });

  test('takes the title in the language of the debate and keeps it when the topic changes (SETUP-04)', async () => {
    const person = await app.person();
    const debate = await steps.draft(person, { ...SOLO, language: 'hi' });
    expect(debate.topic.title).toMatch(/\p{Script=Devanagari}/u);
    const { data } = await person.patch(`/debates/${debate.id}`, { version: 1, language: 'hi-Latn' });
    expect(data.topic.title).not.toMatch(/\p{Script=Devanagari}/u);
    expect(data.version).toBe(2);
  });

  test('refuses a setup that cannot be, with the field that is wrong', async () => {
    const person = await app.person();
    const topic = { topic_id: await steps.topic() };
    const careful = { topic_id: (await person.get('/topics?category=public_policy&limit=1')).data.topics[0].id };
    const send = (body) => person.post('/debates', body, key());
    const angry = { ...DUO, topic: careful, config: { ...DUO.config, personality: 'aggressive' } };
    expect((await send(angry)).error.details).toEqual([{ field: 'config.personality', issue: 'careful_topic' }]);
    const voice = { ...DUO, topic, config: { ...DUO.config, voice: 'somebody' } };
    expect((await send(voice)).error.details).toEqual([{ field: 'config.voice', issue: 'unknown' }]);
    expect((await send({ ...SOLO, topic: { topic_id: `top_${'0'.repeat(32)}` } })).error.code).toBe(
      'TOPIC_NOT_ALLOWED',
    );
    expect((await send({ ...SOLO, topic, user_id: 'x' })).status).toBe(400);
    expect((await send({ ...SOLO, topic, mode: { $ne: '' } })).status).toBe(400);
  });

  test('is made once per key, and a key cannot be used for something else (TURN-02)', async () => {
    const person = await app.person();
    const body = { ...SOLO, topic: { topic_id: await steps.topic() } };
    const own = key();
    const answers = await Promise.all(Array.from({ length: 4 }, () => person.post('/debates', body, own)));
    expect(new Set(answers.map(({ data }) => data.id)).size).toBe(1);
    const other = await person.post('/debates', { ...body, difficulty: 'advanced' }, own);
    expect([other.status, other.error.code]).toEqual([422, 'IDEMPOTENCY_MISMATCH']);
    expect((await person.post('/debates', body)).error.details[0].field).toBe('Idempotency-Key');
    // Another person may use the same key without meeting this debate.
    const stranger = await app.person();
    expect((await stranger.post('/debates', body, own)).data.id).not.toBe(answers[0].data.id);
  });

  test('two edits from the same version: one wins, the other hears about it (LIFE-01)', async () => {
    const person = await app.person();
    const debate = await steps.draft(person);
    const edits = await Promise.all(
      ['for', 'against', 'explore'].map((side) =>
        person.patch(`/debates/${debate.id}`, { version: 1, user_position: side }),
      ),
    );
    expect(edits.map(({ status }) => status).sort()).toEqual([200, 409, 409]);
  });

  test('has room for twenty', async () => {
    const person = await app.person();
    const debate = await steps.draft(person);
    const copy = await row(debate.id);
    await app.db
      .collection('debates')
      .insertMany(
        Array.from({ length: 19 }, () => ({ ...copy, _id: `dbt_${crypto.randomUUID().replaceAll('-', '')}` })),
      );
    const answer = await person.post('/debates', { ...SOLO, topic: { topic_id: await steps.topic() } }, key());
    expect(answer.error.code).toBe('QUOTA_EXCEEDED');
  });
});

describe('every change of state, against the real database (LIFE-01)', () => {
  test.each(STATES.flatMap((from) => STATES.map((to) => [from, to])))('%s to %s', async (from, to) => {
    const id = `dbt_${crypto.randomUUID().replaceAll('-', '')}`;
    const userId = '64b7f0a1c2d3e4f5a6b7c8d9';
    await app.db.collection('debates').deleteMany({ 'config.unit': true });
    const debate = await inTransaction(app.db, (session) =>
      debates.create(
        {
          ...SOLO,
          _id: id,
          user_id: userId,
          status: from,
          attempt_group_id: id,
          last_activity_at: new Date(),
          config: { unit: true },
          topic: {
            title: 'T',
            proposition: 'T',
            category: 'ethics',
            sensitivity: 'standard',
            is_custom: false,
          },
        },
        session,
      ),
    );
    const move = { to, actor: 'system', reason: 'test', requestId: REQUEST };
    if (canMove(from, to)) {
      expect(await lifecycle.transition(debate, move)).toMatchObject({ status: to, version: 2 });
      const [event] = await debates.events(id);
      expect(event).toMatchObject({ from, to, actor: 'system', reason: 'test', request_id: REQUEST });
      // The same change from what is now an old version.
      await expect(lifecycle.transition(debate, move)).rejects.toMatchObject({ code: 'DEBATE_STATE_CONFLICT' });
      expect(await debates.events(id)).toHaveLength(1);
    } else {
      await expect(lifecycle.transition(debate, move)).rejects.toMatchObject({ code: 'DEBATE_STATE_CONFLICT' });
      expect(await row(id)).toMatchObject({ status: from, version: 1 });
      expect(await debates.events(id)).toEqual([]);
    }
  });
});

describe('starting', () => {
  test('counts one debate, freezes the setup and leaves a line behind (COST-01, SETUP-04, LIFE-06)', async () => {
    const person = await app.person();
    const debate = await steps.draft(person);
    expect(await quota(person)).toEqual({ limit: 5, used: 0, left: 5 });
    const { data } = await steps.act(person, 'start', debate);
    expect(data).toMatchObject({ status: 'active', version: 2 });
    expect(data.started_at).not.toBeNull();
    expect(await quota(person)).toEqual({ limit: 5, used: 1, left: 4 });
    const edit = await person.patch(`/debates/${debate.id}`, { version: 2, user_position: 'against' });
    expect(edit.error.code).toBe('DEBATE_STATE_CONFLICT');
  });

  test('pressing twice, or losing the answer, starts it once', async () => {
    const person = await app.person();
    const debate = await steps.draft(person);
    const own = key();
    const start = (options = own, version = 1) => person.post(`/debates/${debate.id}/start`, { version }, options);
    const answers = await Promise.all([start(), start(), start()]);
    expect(answers.map(({ status, data }) => [status, data?.status])).toEqual(Array(3).fill([200, 'active']));
    expect((await quota(person)).used).toBe(1);
    expect((await start(own, 2)).error.code).toBe('IDEMPOTENCY_MISMATCH');
    expect((await start(key())).error.code).toBe('DEBATE_STATE_CONFLICT');
    const second = await steps.draft(person);
    const mixed = await person.post(`/debates/${second.id}/start`, { version: 1 }, own);
    expect(mixed.error.code).toBe('IDEMPOTENCY_MISMATCH');
  });

  test('a mode that is not built yet keeps the draft and costs nothing', async () => {
    const person = await app.person();
    const debate = await steps.draft(person, DUO);
    const answer = await steps.act(person, 'start', debate);
    expect([answer.status, answer.error.code]).toEqual([503, 'MODE_DISABLED']);
    expect((await row(debate.id)).status).toBe('draft');
    expect((await person.get('/users/me/quota')).data.duo.used).toBe(0);
  });

  test('of two debates started at the same moment one runs, and the answer names it (LIFE-03)', async () => {
    const person = await app.person();
    const drafts = [await steps.draft(person), await steps.draft(person)];
    const answers = await Promise.all(drafts.map((debate) => steps.act(person, 'start', debate)));
    const won = answers.findIndex(({ status }) => status === 200);
    const lost = answers[1 - won];
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(lost.error.code).toBe('ACTIVE_DEBATE_EXISTS');
    expect(lost.error.details).toEqual([{ field: 'debate_id', issue: drafts[won].id }]);
    expect((await quota(person)).used).toBe(1);
  });

  test('never more than three paused ones, and resuming counts as running (LIFE-03)', async () => {
    const person = await app.person();
    const paused = [];
    for (let i = 0; i < 3; i += 1) {
      const { data } = await steps.act(person, 'pause', await steps.running(person));
      expect(data.status).toBe('paused');
      paused.push(data);
    }
    const next = await steps.draft(person);
    expect((await steps.act(person, 'start', next)).error.code).toBe('ACTIVE_DEBATE_EXISTS');
    const back = await steps.act(person, 'resume', paused[0]);
    expect(back.data.status).toBe('active');
    expect((await steps.act(person, 'resume', paused[1])).error.details[0].issue).toBe(paused[0].id);
    expect((await quota(person)).used).toBe(3);
  });

  test('the last one of the day goes to one of two (COST-01)', async () => {
    const person = await app.person();
    await person.get('/users/me/quota');
    for (let i = 0; i < 5; i += 1) await steps.act(person, 'cancel', await steps.running(person));
    const answer = await steps.act(person, 'start', await steps.draft(person));
    expect([answer.status, answer.error.code]).toEqual([429, 'QUOTA_EXCEEDED']);
    expect(await quota(person)).toEqual({ limit: 5, used: 5, left: 0 });
    // Nothing half done: the draft is a draft, and no debate runs.
    expect((await person.get('/debates?status=active')).data.debates).toEqual([]);
    expect((await person.get('/debates?status=draft')).data.debates).toHaveLength(1);
  });
});

describe('ending', () => {
  test('without a word there is no score and a reason', async () => {
    const person = await app.person();
    const { data } = await steps.act(person, 'end', await steps.running(person));
    assertContract('debate', data);
    expect(data).toMatchObject({ status: 'completed', end_reason: 'nothing_said', score: null });
    const events = await debates.events(data.id);
    expect(events.map(({ to }) => to)).toEqual(['draft', 'active', 'ending', 'completed']);
  });

  test('a finished debate accepts nothing more', async () => {
    const person = await app.person();
    const { data } = await steps.act(person, 'end', await steps.running(person));
    for (const action of ['pause', 'resume', 'end', 'cancel', 'start']) {
      expect((await steps.act(person, action, data)).error.code).toBe('DEBATE_STATE_CONFLICT');
    }
  });

  test('the same debate once more is the second attempt', async () => {
    const person = await app.person();
    const { data } = await steps.act(person, 'cancel', await steps.running(person));
    const again = await person.post(`/debates/${data.id}/repeat`, { switch_side: false }, key());
    expect(again.data).toMatchObject({ user_position: data.user_position, attempt_number: 2, switched_from: null });
    expect(again.data.config).toEqual(data.config);
  });

  test('the other side is argued alone, as a debate of its own (SETUP-01, PRD 23.3)', async () => {
    const person = await app.person();
    const { data } = await steps.act(person, 'cancel', await steps.running(person));
    const own = key();
    const again = await person.post(`/debates/${data.id}/repeat`, { switch_side: true }, own);
    expect(again.status).toBe(201);
    expect(again.data).toMatchObject({
      ...{ status: 'draft', mode: 'solo', user_position: 'against', attempt_number: 1 },
      switched_from: data.id,
      config: { length_minutes: 3 },
    });
    expect(again.data.topic).toEqual(data.topic);
    const replay = await person.post(`/debates/${data.id}/repeat`, { switch_side: true }, own);
    expect(replay.data.id).toBe(again.data.id);
    const other = await person.post(`/debates/${data.id}/repeat`, { switch_side: false }, own);
    expect(other.error.code).toBe('IDEMPOTENCY_MISMATCH');
    const early = await person.post(`/debates/${again.data.id}/repeat`, { switch_side: false }, key());
    expect(early.error.code).toBe('DEBATE_STATE_CONFLICT');
  });
});

describe('what nobody touches (LIFE-02)', () => {
  const HOUR = 3_600_000;
  const sweepAfter = (ms) =>
    createSweeper({
      debates,
      lifecycle,
      rules: app.context.product.limits.lifecycle,
      logger: silent,
      now: () => Date.now() + ms,
    })(REQUEST);

  test('pauses after 3 minutes, and not before', async () => {
    const person = await app.person();
    const { id } = await steps.running(person);
    await sweepAfter(170_000);
    expect((await row(id)).status).toBe('active');
    await sweepAfter(190_000);
    expect((await row(id)).status).toBe('paused');
  });

  test('gives up a paused debate and a draft after 24 hours, with the reason', async () => {
    const person = await app.person();
    const paused = (await steps.act(person, 'pause', await steps.running(person))).data;
    const draft = await steps.draft(person);
    await sweepAfter(23.9 * HOUR);
    expect([(await row(paused.id)).status, (await row(draft.id)).status]).toEqual(['paused', 'draft']);
    await sweepAfter(24.1 * HOUR);
    expect(await row(paused.id)).toMatchObject({ status: 'abandoned', end_reason: 'inactive' });
    expect(await row(draft.id)).toMatchObject({ status: 'expired', end_reason: 'draft_expired' });
    const last = (await debates.events(paused.id)).at(-1);
    expect(last).toMatchObject({ actor: 'system', reason: 'inactive', request_id: REQUEST });
  });

  test('two workers at once move each debate once', async () => {
    const person = await app.person();
    const { id } = await steps.running(person);
    await Promise.all([sweepAfter(190_000), sweepAfter(190_000)]);
    expect((await debates.events(id)).filter(({ to }) => to === 'paused')).toHaveLength(1);
  });
});

describe('history (HIST-01 to HIST-04)', () => {
  const list = async (person, query = '') => {
    const answer = await person.get(`/debates${query}`);
    expect(answer.status).toBe(200);
    assertContract('debate-list', answer.data);
    return answer;
  };

  test('newest first, page by page, without gaps when two are equally old', async () => {
    const person = await app.person();
    const ids = [];
    for (let i = 0; i < 5; i += 1) ids.unshift((await steps.draft(person)).id);
    const at = new Date(Date.now() - 1000);
    await app.db.collection('debates').updateMany({ _id: { $in: ids.slice(1, 4) } }, { $set: { created_at: at } });
    const seen = [];
    let cursor = '';
    do {
      const { data, json } = await list(person, `?limit=2${cursor && `&cursor=${cursor}`}`);
      seen.push(...data.debates.map(({ id }) => id));
      cursor = json.meta.next_cursor;
    } while (cursor);
    expect(seen).toHaveLength(5);
    expect(new Set(seen)).toEqual(new Set(ids));
    expect(seen[0]).toBe(ids[0]);
  });

  test('every filter', async () => {
    const person = await app.person();
    const solo = await steps.draft(person);
    const duo = await steps.draft(person, DUO);
    await steps.force(solo.id, {
      status: 'completed',
      score_summary: { total: 71, label: 'Strong' },
      created_at: new Date('2026-05-05T12:00:00Z'),
      'topic.title': 'Is 2+2 (really) four?',
      'topic.category': 'science',
    });
    const found = async (query) => (await list(person, query)).data.debates.map(({ id }) => id);
    expect(await found('?mode=duo')).toEqual([duo.id]);
    expect(await found('?status=completed')).toEqual([solo.id]);
    expect(await found('?category=science')).toEqual([solo.id]);
    expect(await found('?score_min=70&score_max=71')).toEqual([solo.id]);
    expect(await found('?score_min=72')).toEqual([]);
    expect(await found('?from=2026-05-05&to=2026-05-05')).toEqual([solo.id]);
    expect(await found('?to=2026-05-04')).toEqual([]);
    expect(await found(`?q=${encodeURIComponent('2+2 (REALLY)')}`)).toEqual([solo.id]);
    expect(await found(`?q=${encodeURIComponent('.*')}`)).toEqual([]);
    expect((await person.get('/debates?from=2026-05-06&to=2026-05-05')).status).toBe(400);
    expect((await person.get('/debates?user_id=x')).status).toBe(400);
    expect((await person.get('/debates?limit=99')).data.debates).toHaveLength(2);
  });

  test('delete, change your mind, delete for good', async () => {
    const person = await app.person();
    const { data: debate } = await steps.act(person, 'end', await steps.running(person));
    const gone = await person.del(`/debates/${debate.id}`);
    assertContract('debate-deletion', gone.data);
    expect((await person.get(`/debates/${debate.id}`)).status).toBe(404);
    expect((await list(person)).data.debates).toEqual([]);
    expect((await person.post(`/debates/${debate.id}/restore`)).data).toEqual(debate);
    await person.del(`/debates/${debate.id}`);
    await steps.force(debate.id, { deleted_at: new Date(Date.now() - 60_000) });
    expect((await person.post(`/debates/${debate.id}/restore`)).status).toBe(404);
    await app.worker.container.sweepDebates(REQUEST);
    expect(await row(debate.id)).toBeNull();
    expect(await debates.events(debate.id)).toEqual([]);
  });

  test('a running debate has to end first', async () => {
    const person = await app.person();
    const debate = await steps.running(person);
    expect((await person.del(`/debates/${debate.id}`)).error.code).toBe('DEBATE_STATE_CONFLICT');
  });
});

describe('turns, at the level of the database (TURN-01, TURN-02, TURN-05)', () => {
  const add = (person, id, fields) =>
    inTransaction(app.db, (session) =>
      debates.addTurn(
        person.id,
        id,
        { participant: 'user', input_type: 'text', content: 'Because.', state: 'completed', is_open: false, ...fields },
        session,
      ),
    );

  test('numbers have no gap and no repeat when eight arrive at once', async () => {
    const person = await app.person();
    const { id } = await steps.running(person);
    await Promise.all(Array.from({ length: 8 }, () => add(person, id)));
    const { data } = await person.get(`/debates/${id}/turns`);
    assertContract('debate-turns', data);
    expect(data.turns.map((turn) => turn.sequence_number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  test('one open turn per person, and one turn per key', async () => {
    const person = await app.person();
    const { id } = await steps.running(person);
    await add(person, id, { is_open: true, state: 'analyzing' });
    await expect(add(person, id, { is_open: true, state: 'analyzing' })).rejects.toThrow('one_open_turn');
    await add(person, id, { participant: 'opponent', is_open: true, input_type: 'generated' });
    await add(person, id, { idempotency_key: 'k1' });
    await expect(add(person, id, { idempotency_key: 'k1' })).rejects.toThrow('idempotency');
    await add(person, id, { idempotency_key: 'k2' });
  });

  test('somebody else cannot add one, and none after the end', async () => {
    const [person, other] = [await app.person(), await app.person()];
    const debate = await steps.running(person);
    expect(await add(other, debate.id)).toBeNull();
    await add(person, debate.id);
    const { data } = await steps.act(person, 'end', debate);
    expect(data.status).toBe('evaluating');
    expect(await add(person, debate.id)).toBeNull();
  });
});

const TURN = `trn_${'0'.repeat(32)}`;
const REPAIR = `rep_${'0'.repeat(32)}`;

describe('Journey 11: another person meets a wall that looks like nothing', () => {
  test('every address of a debate answers 404, never 403, and says the same as for one that does not exist', async () => {
    const [owner, other] = [await app.person(), await app.person()];
    const debate = await steps.running(owner);
    const before = await row(debate.id);
    const calls = [
      ['GET', ''],
      ['PATCH', '', { version: 2, user_position: 'against' }],
      ['DELETE', ''],
      ['POST', '/restore', {}],
      ['POST', '/start', { version: 2 }],
      ['POST', '/pause', { version: 2 }],
      ['POST', '/resume', { version: 2 }],
      ['POST', '/end', { version: 2 }],
      ['POST', '/cancel', { version: 2 }],
      ['POST', '/repeat', { switch_side: false }],
      ['GET', '/turns'],
      ['GET', '/room'],
      ['GET', '/events'],
      ['POST', '/turns', { input_type: 'text', content: 'Mine.' }],
      ['POST', `/turns/${TURN}/submit`],
      ['POST', `/turns/${TURN}/retry`],
      ['POST', `/turns/${TURN}/ack`],
      ['POST', `/turns/${TURN}/send`, {}],
      ['POST', `/turns/${TURN}/discard`],
      ['POST', '/hand', { raised: true }],
      ['POST', '/pass', { reason: 'pass' }],
      ['POST', '/easier'],
      ['GET', '/transcript'],
      ['PATCH', '/transcript', { reset: true }],
      ['GET', '/evaluation'],
      ['POST', '/evaluation', { transcript_checked: true }],
      ['POST', '/evaluation/retry'],
      ['POST', '/evaluation/feedback', { fair: true }],
      ['GET', '/recordings'],
      ['GET', '/focus'],
      ['GET', '/argument-map'],
      ['GET', '/repairs'],
      ['POST', '/repairs', { argument_unit_id: 'a1', input_type: 'text', content: 'One two three four five.' }],
      ['POST', `/repairs/${REPAIR}/submit`],
      ['POST', `/repairs/${REPAIR}/retry`],
    ];
    const nothing = `dbt_${'0'.repeat(32)}`;
    for (const [method, path, body] of calls) {
      const theirs = await other.send(method, `/debates/${debate.id}${path}`, body, key());
      const none = await other.send(method, `/debates/${nothing}${path}`, body, key());
      const odd = await other.send(method, `/debates/__proto__${path}`, body, key());
      expect([method, path, theirs.status, none.status, odd.status]).toEqual([method, path, 404, 404, 404]);
      expect(theirs.error).toEqual(none.error);
      const signedOut = await app.browser().send(method, `/debates/${debate.id}${path}`, body, key());
      expect(signedOut.status).toBe(401);
    }
    expect((await other.get('/debates')).data.debates).toEqual([]);
    expect(await row(debate.id)).toEqual(before);
  });

  test('every debate route in the app is on that list', async () => {
    const { debateRoutes } = await import('../src/modules/debates/routes.js');
    const { roomRoutes } = await import('../src/modules/rooms/routes.js');
    const router = debateRoutes({ sessions: {}, debates: {}, history: {}, modes: [] });
    const rooms = roomRoutes({ services: { auth: { sessions: {} } }, sse: {}, modes: [] });
    const routes = [...router.stack, ...rooms.stack]
      .filter((layer) => layer.route)
      .flatMap(({ route }) => Object.keys(route.methods).map((method) => `${method} ${route.path}`));
    expect(routes.sort()).toEqual(
      [
        'get /',
        'post /',
        'get /setup',
        'get /:id',
        'patch /:id',
        'delete /:id',
        'post /:id/restore',
        'post /:id/start',
        'post /:id/repeat',
        'post /:id/pause',
        'post /:id/resume',
        'post /:id/end',
        'post /:id/cancel',
        'get /:id/turns',
        'get /:id/room',
        'get /:id/events',
        'post /:id/turns',
        'post /:id/turns/:turnId/submit',
        'post /:id/turns/:turnId/retry',
        'post /:id/turns/:turnId/ack',
        // Signed address instead of a session. Its own test is in duo.test.js.
        'get /:id/turns/:turnId/audio/:index',
        'post /:id/turns/:turnId/send',
        'post /:id/turns/:turnId/discard',
        'post /:id/hand',
        'post /:id/pass',
        'post /:id/easier',
        'get /:id/transcript',
        'patch /:id/transcript',
        'get /:id/evaluation',
        'post /:id/evaluation',
        'post /:id/evaluation/retry',
        'post /:id/evaluation/feedback',
        'get /:id/recordings',
        'get /:id/focus',
        'get /:id/argument-map',
        'get /:id/repairs',
        'post /:id/repairs',
        'post /:id/repairs/:repairId/submit',
        'post /:id/repairs/:repairId/retry',
      ].sort(),
    );
  });
});

test('every index of PRD 40.2 is there', async () => {
  const names = async (collection) =>
    (await app.db.collection(collection).indexes()).map(({ key: fields, unique, expireAfterSeconds }) =>
      [Object.keys(fields).join('+'), unique && 'unique', expireAfterSeconds !== undefined && 'ttl']
        .filter(Boolean)
        .join(' '),
    );
  expect(await names('debates')).toEqual(
    expect.arrayContaining([
      'user_id+created_at',
      'user_id+mode+created_at',
      'user_id+status',
      'status+last_activity_at',
      'user_id+attempt_group_id',
      'user_id unique',
    ]),
  );
  expect(await names('debate_turns')).toEqual(
    expect.arrayContaining([
      'debate_id+sequence_number unique',
      'debate_id unique',
      'debate_id+idempotency_key unique',
    ]),
  );
  expect(await names('debate_events')).toEqual(expect.arrayContaining(['created_at ttl']));
  expect(await names('topics')).toEqual(expect.arrayContaining(['status+category+difficulty', 'slug unique']));
  expect(await names('transcripts')).toEqual(expect.arrayContaining(['turn_id unique', 'debate_id']));
  expect(await names('recordings')).toEqual(expect.arrayContaining(['status+delete_after', 'debate_id+created_at']));
  expect(await names('debate_evaluations')).toEqual(
    expect.arrayContaining(['debate_id+evaluator_version+input_hash unique', 'user_id+created_at']),
  );
  expect(await names('skill_scores')).toEqual(expect.arrayContaining(['user_id+skill+scored_at']));
  expect(await names('usage_events')).toEqual(expect.arrayContaining(['user_ref+created_at', 'created_at ttl']));
  expect(await names('notifications')).toEqual(expect.arrayContaining(['user_id+created_at', 'created_at ttl']));
  expect(await names('quota_counters')).toEqual(expect.arrayContaining(['user_id+day unique']));
});

test('deleting an account leaves no debate, turn, event, counter or key behind (PRD 53.5)', async () => {
  const person = await app.person();
  const debate = await steps.running(person);
  await app.worker.container.db; // the worker shares the erasers
  const text = async () => {
    const found = [];
    for (const name of ['debates', 'debate_turns', 'debate_events', 'quota_counters', 'idempotency_keys'])
      for (const item of await app.db.collection(name).find().toArray())
        if (JSON.stringify(item).includes(person.id) || JSON.stringify(item).includes(debate.id)) found.push(name);
    return new Set(found);
  };
  expect((await text()).size).toBe(4);
  await person.post('/users/me/deletion');
  await person.post('/users/me/deletion', { code: await app.codeFor(person.email, /deletion code/) });
  await app.db.collection('data_requests').updateMany({}, { $set: { run_after: new Date(0) } });
  await app.worker.container.account.queueDueDeletions(REQUEST);
  await app.mailTo(person.email, /is deleted/);
  expect(Array.from(await text())).toEqual([]);
});
