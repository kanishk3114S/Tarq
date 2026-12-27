import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { assertContract } from '../src/platform/contracts.js';
import { seal } from '../src/platform/crypto.js';
import { createTopicRepository } from '../src/modules/topics/repository.js';
import { baseEnv, startAiStub } from './helpers.js';
import { startAccounts } from './people.js';

const MY_TOPIC = { text: '  My city should   build more parks ', language: 'en' };
const allowed = {
  schema_version: 1,
  result: 'allow',
  proposition: 'Cities should build more parks',
  category: 'environment',
  reason: null,
};
let app;
let ai;
let answer;
beforeAll(async () => {
  ai = await startAiStub(({ write, res }) => {
    if (answer) write(answer);
    res.end();
  });
  app = await startAccounts(12, { env: { AI_SERVICE_URL: ai.url }, limits: { otp_per_ip_hour: 10_000 } });
});
afterAll(async () => {
  await app.stop();
  await ai.close();
});
beforeEach(() => {
  answer = allowed;
});

describe('the catalogue', () => {
  test('has the 60 starter topics, six per category, in every difficulty and three languages (TOPIC-01, TOPIC-06)', async () => {
    const topics = await app.db.collection('topics').find().toArray();
    expect(topics).toHaveLength(60);
    const { data } = await app.browser().get('/topics/categories');
    assertContract('topic-categories', data);
    expect(data.categories.map(({ count }) => count)).toEqual(Array(10).fill(6));
    expect(
      data.categories.filter(({ sensitivity }) => sensitivity === 'careful').map(({ category }) => category),
    ).toEqual(['public_policy']);
    for (const topic of topics) {
      expect(new Set(Object.values(topic.titles)).size).toBe(3);
      expect(topic.titles.hi).toMatch(/\p{Script=Devanagari}/u);
      expect(topic.titles['hi-Latn']).not.toMatch(/\p{Script=Devanagari}/u);
      expect(topic.background.en.split(/\s+/).length).toBeLessThanOrEqual(60);
      expect(topic.starters.en.for).not.toBe(topic.starters.en.against);
    }
    expect(new Set(topics.map(({ difficulty }) => difficulty)).size).toBe(3);
  });

  test('never claims that a person reviewed them', async () => {
    const topics = await app.db.collection('topics').find().toArray();
    expect(topics.every((topic) => topic.needs_native_review && topic.reviewed_by === null)).toBe(true);
  });

  test('in production they wait as drafts until somebody approves them (TOPIC-02)', async () => {
    const repository = createTopicRepository(app.db.useDb(`${app.db.name}_prod`));
    const [starter] = JSON.parse(readFileSync(new URL('../src/modules/topics/starter-topics.json', import.meta.url)));
    await repository.addMissing([starter], 'draft');
    await repository.addMissing([starter], 'active');
    expect(await repository.list({ status: 'active', limit: 5 })).toEqual([]);
    expect(await repository.list({ limit: 5 })).toHaveLength(1);
  });

  test('is public, cached and comes in pages', async () => {
    const visitor = app.browser();
    const first = await visitor.get('/topics?limit=50');
    assertContract('topic-list', first.data);
    expect(first.headers.get('cache-control')).toContain('public');
    const second = await visitor.get(`/topics?limit=50&cursor=${first.json.meta.next_cursor}`);
    const ids = [...first.data.topics, ...second.data.topics].map(({ id }) => id);
    expect(new Set(ids).size).toBe(60);
    expect(second.json.meta.next_cursor).toBeNull();
    const some = await visitor.get('/topics?category=sports&difficulty=beginner');
    expect(some.data.topics.map(({ category, difficulty }) => [category, difficulty])).toEqual([
      ['sports', 'beginner'],
      ['sports', 'beginner'],
    ]);
  });

  test.each([
    ['category=gossip'],
    ['category=sports&category=science'],
    ['status=draft'],
    ['cursor=bm90LWpzb24'],
    [`cursor=${Buffer.from('[{"$ne":1}]').toString('base64url')}`],
  ])('refuses the filter %s', async (query) => {
    expect((await app.browser().get(`/topics?${query}`)).status).toBe(400);
  });

  test('one topic by id, and a draft looks like one that does not exist', async () => {
    const [topic] = (await app.browser().get('/topics?limit=1')).data.topics;
    const one = await app.browser().get(`/topics/${topic.id}`);
    assertContract('topic', one.data);
    await app.db.collection('topics').updateOne({ _id: topic.id }, { $set: { status: 'draft' } });
    expect((await app.browser().get(`/topics/${topic.id}`)).status).toBe(404);
    await app.db.collection('topics').updateOne({ _id: topic.id }, { $set: { status: 'active' } });
    expect((await app.browser().get('/topics/not-an-id')).status).toBe(404);
  });
});

describe('a random topic', () => {
  test('is its own route and never taken for an id', async () => {
    const person = await app.person();
    const { status, data } = await person.get('/topics/random?difficulty=advanced');
    expect([status, data.difficulty]).toEqual([200, 'advanced']);
    assertContract('topic', data);
    // Without its filter it says so. As an id it would have answered 404.
    expect((await person.get('/topics/random')).status).toBe(400);
    expect((await app.browser().get('/topics/random?difficulty=advanced')).status).toBe(401);
  });

  test('skips what was argued in the last 60 days, and starts over when nothing is left (TOPIC-04)', async () => {
    const person = await app.person();
    const { topics } = (await person.get('/topics?category=sports&difficulty=beginner')).data;
    const argued = async (id, daysAgo) => {
      const { data } = await person.post(
        '/debates',
        {
          mode: 'solo',
          topic: { topic_id: id },
          user_position: 'for',
          difficulty: 'beginner',
          language: 'en',
          input_mode: 'text',
          keep_audio: false,
          config: { length_minutes: 1 },
        },
        { headers: { 'idempotency-key': crypto.randomUUID() } },
      );
      const at = new Date(Date.now() - daysAgo * 86_400_000);
      await app.db
        .collection('debates')
        .updateOne({ _id: data.id }, { $set: { started_at: at, status: 'completed', created_at: at } });
      return data.id;
    };
    const url = '/topics/random?difficulty=beginner&category=sports';
    const seen = async () => {
      const found = new Set();
      for (let i = 0; i < 12; i += 1) found.add((await person.get(url)).data.id);
      return found;
    };
    const old = await argued(topics[0].id, 61);
    expect((await seen()).size).toBe(2);
    await app.db.collection('debates').updateOne({ _id: old }, { $set: { started_at: new Date() } });
    expect(Array.from(await seen())).toEqual([topics[1].id]);
    await argued(topics[1].id, 1);
    expect((await seen()).size).toBe(2);
  });
});

describe('a topic somebody wrote (TOPIC-07)', () => {
  test('is tidied, sent signed and without who they are, and counts once', async () => {
    const person = await app.person();
    const before = ai.calls.length;
    const { status, data } = await person.post('/topics/custom/check', MY_TOPIC);
    expect(status).toBe(200);
    assertContract('topic-check-result', data);
    expect(data).toMatchObject({ result: 'allow', sensitivity: 'standard', alternatives: [], checks_left: 9 });
    const [call] = ai.calls.slice(before);
    expect(call.signed).toBe(true);
    expect(call.body).toEqual({
      text: 'My city should build more parks',
      language: 'en',
      user_ref: expect.stringMatching(/^usr_[0-9a-f]{64}$/),
    });
    expect(JSON.stringify(call.body)).not.toContain(person.id);
  });

  test('a careful one keeps that mark', async () => {
    const person = await app.person();
    answer = { ...allowed, result: 'careful', category: 'society' };
    expect((await person.post('/topics/custom/check', MY_TOPIC)).data.sensitivity).toBe('careful');
  });

  test('a refused one says why and offers three of ours', async () => {
    const person = await app.person();
    answer = { schema_version: 1, result: 'reject', proposition: null, category: null, reason: 'violence' };
    const { data } = await person.post('/topics/custom/check', MY_TOPIC);
    assertContract('topic-check-result', data);
    expect(data).toMatchObject({ reason: 'violence', check_token: null, proposition: null });
    expect(new Set(data.alternatives.map(({ id }) => id)).size).toBe(3);
    expect(data.alternatives.every(({ sensitivity }) => sensitivity === 'standard')).toBe(true);
  });

  test('ten a day and no more, also when twelve arrive at once', async () => {
    const person = await app.person();
    const all = await Promise.all(Array.from({ length: 12 }, () => person.post('/topics/custom/check', MY_TOPIC)));
    const codes = all.map(({ status }) => status).sort();
    expect(codes).toEqual([...Array(10).fill(200), 429, 429]);
    const refused = all.find(({ status }) => status === 429);
    expect(refused.error.code).toBe('QUOTA_EXCEEDED');
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  test('a check that failed is given back (COST-01), and a strange answer is never passed on', async () => {
    const person = await app.person();
    for (const broken of [{ ...allowed, result: 'yes' }, null]) {
      answer = broken;
      expect((await person.post('/topics/custom/check', MY_TOPIC)).status).toBe(503);
    }
    expect((await person.get('/users/me/quota')).data.topic_checks).toEqual({ limit: 10, used: 0, left: 10 });
  });

  test.each([
    [{ text: 'Parks', language: 'en' }],
    [{ text: `Parks${' '.repeat(20)}`, language: 'en' }],
    [{ text: 'a'.repeat(201), language: 'en' }],
    [{ text: { $gt: '' }, language: 'en' }],
  ])('refuses %j before it costs anything', async (body) => {
    const person = await app.person();
    expect((await person.post('/topics/custom/check', body)).status).toBe(400);
    expect((await person.get('/users/me/quota')).data.topic_checks.used).toBe(0);
  });
});

describe('a debate about a topic somebody wrote', () => {
  const setup = (token) => ({
    mode: 'solo',
    topic: { check_token: token },
    user_position: 'for',
    difficulty: 'beginner',
    language: 'en',
    input_mode: 'text',
    keep_audio: false,
    config: { length_minutes: 1 },
  });
  const create = (person, token) =>
    person.post('/debates', setup(token), { headers: { 'idempotency-key': crypto.randomUUID() } });

  test('takes the checked words and nobody else can use them', async () => {
    const [person, other] = [await app.person(), await app.person()];
    const { check_token: token } = (await person.post('/topics/custom/check', MY_TOPIC)).data;
    const { status, data } = await create(person, token);
    expect(status).toBe(201);
    expect(data.topic).toMatchObject({ topic_id: null, title: allowed.proposition, is_custom: true });
    expect((await create(other, token)).error.code).toBe('TOPIC_NOT_ALLOWED');
    const last = token.at(-1) === 'A' ? 'B' : 'A';
    expect((await create(person, `${token.slice(0, -2)}${last}${last}`)).error.code).toBe('TOPIC_NOT_ALLOWED');
  });

  test('a token that is too old or was made for something else is refused', async () => {
    const person = await app.person();
    const content = {
      kind: 'topic-check',
      user: person.id,
      proposition: 'Anything I want here',
      category: 'ethics',
      sensitivity: 'standard',
    };
    const old = seal({ ...content, until: Date.now() - 1 }, baseEnv.JOB_PAYLOAD_KEY);
    const other = seal({ ...content, kind: 'email', until: Date.now() + 60_000 }, baseEnv.JOB_PAYLOAD_KEY);
    for (const token of [old, other]) expect((await create(person, token)).error.code).toBe('TOPIC_NOT_ALLOWED');
  });
});
