import { readFileSync } from 'node:fs';
import { levelName, levelScore } from '../src/modules/evaluations/arithmetic.js';
import { EMPTY_LEDGER } from '../src/modules/rooms/duo.js';
import { startAiStub } from './helpers.js';

const rubrics = JSON.parse(readFileSync(new URL('../../../config/rubrics.json', import.meta.url), 'utf8'));
export const SPEECH =
  'Schools should start later because teenagers sleep late and lose hours of rest before the first lesson. ' +
  'When they are tired they learn less, and the teachers have to repeat what was already taught. ' +
  'A later start costs very little, since buses and staff only move by one hour in the morning.';
const VERSION = 'r1.j1.w1.s1.fake-llm-1';

/** @param {string} [text] */
export const transcriptOf = (text = SPEECH, confidence = 0.93) => ({
  status: 'ok',
  code: null,
  retryable: false,
  transcript: {
    text,
    language: 'en',
    language_confidence: 0.99,
    segments: text
      .split(/(?<=\.) /)
      .map((part, i) => ({ id: `s${i + 1}`, start_ms: i * 5000, end_ms: (i + 1) * 5000, text: part, confidence })),
    words: null,
    audio_duration_ms: 15_000,
    provider: 'fake',
    model: 'fake-stt-1',
    mode: 'verbatim',
    is_verbatim: true,
  },
  usage: { provider: 'fake', model: 'fake-stt-1', seconds: 15, calls: 1, cost_usd: 0, latency_ms: 12 },
});
export const silence = () => ({
  status: 'failed',
  code: 'NO_SPEECH_DETECTED',
  retryable: false,
  transcript: null,
  usage: null,
});

/** Every criterion at one level. @param {string} mode @param {number} [level] */
export function scored(mode, level = 3, extra = {}) {
  const score = levelScore(level, 'mid');
  const criteria = rubrics.modes[mode].map(({ key, name, weight, skill }) => ({
    key,
    name,
    weight,
    skill,
    level,
    placement: 'mid',
    score,
    level_name: levelName(score),
    absence: false,
    reason: 'One reason supports the claim.',
    quotes: [{ segment_id: 'U1.1', text: 'teenagers sleep late', turn_id: 'U1', start_ms: null, end_ms: null }],
    improvement: 'Say when the claim would not hold.',
  }));
  return {
    schema_version: 1,
    status: 'scored',
    reason: null,
    evaluator_version: VERSION,
    mode,
    language: 'en',
    user_words: 120,
    edited_ratio: 0,
    labels: [],
    overall: score,
    level_name: levelName(score),
    counts_in_trends: true,
    criteria,
    report: {
      verdict: 'A clear position with one real reason.',
      next_step: { criterion: 'evidence', instruction: 'Add one example.' },
      strongest: null,
      weakest: [],
      missing_perspectives: [],
      missed_counterarguments: [],
      needs_support: [],
      reasoning_slips: [],
      wording: 'template',
    },
    injection_suspected: false,
    usage: { llm_calls: 2, input_tokens: 900, output_tokens: 400, cost_usd: null, latency_ms: 2100 },
    ...extra,
  };
}
export const notScored = (mode, reason) =>
  scored(mode, 3, {
    status: 'not_scored',
    reason,
    overall: null,
    level_name: null,
    counts_in_trends: false,
    criteria: [],
    report: null,
    usage: { llm_calls: 0, input_tokens: 0, output_tokens: 0, cost_usd: 0, latency_ms: 1 },
  });

export const REPLY = ['You say tired pupils learn less.', 'Why would one hour change that?'];
const wav = Buffer.concat([Buffer.from('RIFF....WAVEfmt ....0123456789abcdefdata....'), Buffer.alloc(20)]);

const say = (state, speaker, text, more = {}) => ({
  type: 'reply.done',
  speaker,
  text,
  obligation_ids: [],
  reply_to_turn_id: null,
  quoted_turn_id: null,
  mentions: [],
  closing: false,
  safety: null,
  state,
  ...more,
});
/** The rules of Python in short: enough to play a whole discussion. The real ones are tested there. */
export async function* discuss({ body, pause = async () => {} }) {
  const { event } = body;
  let state = { ...body.state, mentioned: [] };
  const change = (changes) => (state = { ...state, ...changes });
  const moderator = (text) => {
    change({ message_number: state.message_number + 1 });
    return say(state, 'moderator', text);
  };
  const open = () => {
    const isOver = state.agent_messages_this_round >= 2;
    const last = isOver && state.round >= state.rounds;
    change({
      is_user_window_open: true,
      agent_messages_in_a_row: 0,
      agent_messages_this_round: isOver ? 0 : state.agent_messages_this_round,
      stage: last ? 'closing' : 'rounds',
      round: isOver && !last ? state.round + 1 : state.round,
    });
  };
  const close = () => change({ is_user_window_open: false, agent_messages_in_a_row: 0 });
  let first = 'agent_a';
  if (event.type === 'open' && state.message_number === 0) yield moderator('Welcome.');
  if (event.type === 'user_turn') {
    close();
    change({ message_number: state.message_number + 1, passes: 0 });
    first = event.mentions[0] ?? 'agent_b';
  }
  if (event.type === 'pass') {
    close();
    change({ passes: state.passes + 1 });
    if (state.passes % 2 === 0) {
      open();
      yield moderator('Axiom asked: "Who pays?" What is your answer?');
      yield { type: 'done', next: 'user', state };
      return;
    }
  }
  const isClosing = state.stage === 'closing';
  if (event.type === 'continue' && state.spoken.agent_a > state.spoken.agent_b) first = 'agent_b';
  const order = [first, first === 'agent_a' ? 'agent_b' : 'agent_a'];
  let count = 0;
  while (event.type !== 'hand' && state.agent_messages_in_a_row < 2 && !state.is_user_window_open) {
    const speaker = order[count++];
    yield { type: 'stage', stage: 'generating_response', speaker };
    await pause(speaker);
    const number = state.message_number + 1;
    change({
      message_number: number,
      agent_messages_this_round: state.agent_messages_this_round + 1,
      agent_messages_in_a_row: state.agent_messages_in_a_row + 1,
      spoken: { ...state.spoken, [speaker]: number },
    });
    const items = ['input_tokens', 'output_tokens'].map((unit) => ({
      ...{ service: 'llm', units: 500, unit, provider: 'fake', model: 'fake-llm-1', cost_usd: 0, calls: 1 },
    }));
    yield { type: 'usage', speaker, items };
    const answers = event.type === 'user_turn' && count === 1 ? { reply_to_turn_id: event.turn_id } : {};
    yield say(state, speaker, `Message ${number} of ${speaker}.`, { ...answers, closing: isClosing });
    if (body.voices) {
      const sound = { mime: 'audio/wav', duration_ms: 900, data_b64: wav.toString('base64') };
      yield { type: 'audio', speaker, index: 0, ...sound };
    }
  }
  if (isClosing) change({ stage: 'over' });
  else open();
  yield { type: 'done', next: ['closing', 'over'].includes(state.stage) ? state.stage : 'user', state };
}

/** What the private service answers, with one place to change each answer. */
export async function startDebateAi() {
  const answers = {
    transcribe: () => transcriptOf(),
    evaluate: ({ mode }) => scored(mode),
    media: () => ({ status: 'unavailable', mime_type: null, size_bytes: null, duration_ms: null }),
    group: discuss,
    /** One level better than before. */
    repair: ({ before_level: before }) => ({
      schema_version: 1,
      status: 'judged',
      reason: null,
      level_before: before ?? 2,
      level_after: (before ?? 2) + 1,
      comment: 'You now give an example.',
      evaluator_version: VERSION,
      usage: { llm_calls: 1, input_tokens: 300, output_tokens: 50, cost_usd: 0, latency_ms: 700 },
    }),
    fairness: ({ earlier }) => ({
      schema_version: 1,
      points: earlier.map(({ id }) => ({
        id,
        treatment: 'missed',
        quote: null,
        note: 'You did not come back to this.',
      })),
      usage: { llm_calls: 1, input_tokens: 300, output_tokens: 50, cost_usd: 0, latency_ms: 700 },
    }),
    /** Lines, or a function that writes them itself. */
    duo: ({ body }) => [
      { type: 'stage', stage: 'generating_response' },
      ...REPLY.map((text, index) => ({ type: 'reply.sentence', index, text })),
      {
        type: 'reply.done',
        text: REPLY.join(' '),
        move: 'attack_premise',
        evidence_ids: [],
        ledger: { ...EMPTY_LEDGER, summary: `Round ${body.round ?? 0}.` },
        off_topic: /weather/.test(body.user_text ?? ''),
        safety: null,
      },
      ...(body.voice
        ? REPLY.map((_, index) => ({
            type: 'audio',
            index,
            mime: 'audio/wav',
            duration_ms: 900,
            data_b64: wav.toString('base64'),
          }))
        : []),
      {
        type: 'usage',
        items: [
          {
            service: 'llm',
            units: 700,
            unit: 'input_tokens',
            provider: 'fake',
            model: 'fake-llm-1',
            cost_usd: 0,
            calls: 1,
          },
          {
            service: 'llm',
            units: 60,
            unit: 'output_tokens',
            provider: 'fake',
            model: 'fake-llm-1',
            cost_usd: 0,
            calls: 1,
          },
        ],
      },
      { type: 'done' },
    ],
  };
  const stub = await startAiStub(async (call) => {
    const { path, body, write, res } = call;
    if (path.endsWith('/transcribe')) write(await answers.transcribe(body));
    else if (path.endsWith('/evaluate')) {
      for (const stage of ['reading', 'checking_evidence', 'scoring', 'writing_feedback'])
        write({ type: 'stage', stage });
      const result = await answers.evaluate(body);
      write(result.type ? result : { type: 'result', result });
    } else if (path.endsWith('/repair')) write(await answers.repair(body));
    else if (path.endsWith('/fairness')) write(await answers.fairness(body));
    else if (path.endsWith('/media/playback')) write(answers.media(body));
    else if (path.includes('/threads/')) write({ deleted: true });
    else if (path.endsWith('/group/next')) {
      for await (const line of answers.group(call)) {
        if (res.destroyed) return;
        write(line);
      }
    } else for (const line of await answers.duo(call)) write(line);
    res.end();
  });
  return { ...stub, answers, to: (part) => stub.calls.filter(({ path }) => path.includes(part)) };
}
