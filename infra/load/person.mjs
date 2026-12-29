/** One person with one open debate, as the web app talks to the server: requests, one event stream, reconnects. */
import { request } from 'node:http';
import { LOOK_AGAIN } from '../../apps/web/src/features/room/room-state.js';

export const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const SAID =
  'Schools should start later because teenagers sleep late and lose hours of rest before the first lesson. ' +
  'When they are tired they learn less, and the teachers have to repeat what was already taught.';
const SETUPS = {
  solo: { mode: 'solo', user_position: 'for', config: { length_minutes: 3 } },
  duo: {
    mode: 'duo',
    user_position: 'for',
    config: { rounds: 5, personality: 'challenging', voice: null, speed: 1 },
  },
  group: { mode: 'group', user_position: 'explore', config: { rounds: 4, agent_voice: false } },
};

/**
 * @param {{origins: string[], web: string, token: string, topicId: string, mode: string, measure: any, think: () => number}} options
 */
export function createPerson({ origins, web, token, topicId, mode, measure, think }) {
  const state = { id: null, mode, room: null, ids: [], full: [], sent: 0, connects: 0, done: false, error: null };
  const headers = { authorization: `Bearer ${token}`, origin: web, 'x-tarq-client': 'web' };
  /** Every request and every reconnect goes to the next api: nothing may depend on one process remembering. */
  let turn = 0;
  const origin = () => origins[(turn += 1) % origins.length];
  let stream = null;
  let lastId = '';
  let changed = () => {};

  async function call(method, path, body, idempotency) {
    const startedAt = performance.now();
    const answer = await fetch(`${origin()}${path}`, {
      method,
      headers: {
        ...headers,
        ...(body && { 'content-type': 'application/json' }),
        ...(idempotency && { 'idempotency-key': idempotency }),
      },
      body: body && JSON.stringify(body),
    });
    const json = await answer.json();
    const name = `${method} ${path.replace(/dbt_\w+/, ':id')}`;
    measure.request(method === 'GET' ? 'read' : 'write', performance.now() - startedAt, answer.status, name);
    if (!answer.ok) throw new Error(`${name} ${answer.status} ${json.error?.code}`);
    return json.data;
  }
  const refresh = async () => {
    state.room = await call('GET', `/debates/${state.id}/room`);
    changed();
  };

  function receive(text) {
    const field = (name) => new RegExp(`^${name}: (.*)$`, 'm').exec(text)?.[1];
    const event = field('event');
    const id = field('id');
    if (!id || event === 'heartbeat') return;
    if (event === 'state') {
      // Everything up to this event is part of it. What comes later has to arrive one by one.
      state.full.push({ after: lastId, upTo: id });
    } else {
      // The first half of an id is when Redis stored the event. Both read the clock of this computer.
      if (!state.catchingUp) measure.delivery(Date.now() - Number(id.split('-')[0]), event);
      state.ids.push(id);
      if (LOOK_AGAIN.has(event)) void refresh().catch((error) => (state.error ??= error.message));
    }
    lastId = id;
    if (event === 'evaluation.ready') state.done = true;
  }
  /** Resolves when the server has answered. */
  const connect = () =>
    new Promise((resolve, reject) => {
      state.connects += 1;
      const startedAt = performance.now();
      const req = request(`${origin()}/debates/${state.id}/events`, {
        headers: { ...headers, ...(lastId && { 'last-event-id': lastId }) },
      });
      stream = req;
      req.on('response', (res) => {
        measure.connect(performance.now() - startedAt, res.statusCode);
        let rest = '';
        // What was missed while the line was cut is old by nature, so it is not counted as slow.
        state.catchingUp = Boolean(lastId);
        setTimeout(() => (state.catchingUp = false), 500);
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          rest += chunk;
          const parts = rest.split('\n\n');
          rest = parts.pop();
          parts.forEach(receive);
        });
        resolve(null);
      });
      req.on('error', (error) => (req.destroyed ? resolve(null) : reject(error)));
      req.end();
    });

  async function until(test, seconds = 60) {
    const deadline = Date.now() + seconds * 1000;
    while (!test(state.room)) {
      if (state.error) throw new Error(state.error);
      if (Date.now() > deadline) throw new Error(`${mode} waited ${seconds} s in ${state.room.live?.phase}`);
      await Promise.race([new Promise((resolve) => (changed = resolve)), pause(1000)]);
    }
  }
  async function say(content = SAID) {
    const key = crypto.randomUUID();
    const body = { input_type: 'text', content };
    const send = () => call('POST', `/debates/${state.id}/turns`, body, key);
    state.sent += 1;
    // Every third one is pressed twice (SOLO-14): both answers have to name the same turn.
    const answers = await Promise.all(state.sent % 3 === 0 ? [send(), send()] : [send()]);
    if (new Set(answers.map(({ turn }) => turn.id)).size !== 1) throw new Error('One turn became two');
    await refresh();
  }

  const play = {
    async solo(isTime) {
      while (!isTime()) {
        await pause(think());
        await call('GET', '/dashboard');
      }
      await say();
      await call('POST', `/debates/${state.id}/evaluation`, { transcript_checked: true }, crypto.randomUUID());
    },
    async duo() {
      await until(({ live }) => live?.phase === 'rounds');
      for (let round = 1; round <= 5; round += 1) {
        await pause(think());
        await say();
        await until(({ live }) => live.round === round);
      }
      await pause(think());
      await say('That is why schools should start later.');
    },
    async group() {
      const isOpen = ({ live, debate }) => Boolean(live?.group?.window_ends_at) || debate.status !== 'active';
      for (let turn = 1; turn <= 5; turn += 1) {
        await until(isOpen);
        await pause(think());
        await say(turn === 5 ? 'In short: it is worth it.' : SAID);
      }
    },
  };

  return {
    state,
    async begin() {
      const topic = { topic_id: topicId };
      const more = { difficulty: 'beginner', language: 'en', input_mode: 'text', keep_audio: false };
      const draft = await call('POST', '/debates', { topic, ...more, ...SETUPS[mode] }, crypto.randomUUID());
      state.id = draft.id;
      await call('POST', `/debates/${draft.id}/start`, { version: draft.version }, crypto.randomUUID());
      await connect();
      await refresh();
    },
    async play(isTime) {
      await play[mode](isTime);
      const deadline = Date.now() + 60_000;
      while (!state.done && Date.now() < deadline) await pause(200);
      if (!state.done) throw new Error(`${mode} got no report within 60 s`);
      stream?.destroy();
    },
    /** The line is cut without a goodbye, and comes back at once. */
    async cut() {
      if (state.done) return;
      stream?.destroy();
      await connect();
    },
  };
}
