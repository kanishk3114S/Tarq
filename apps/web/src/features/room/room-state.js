/**
 * Everything a room shows, from one full look and the events after it. The server is always right: a full look replaces
 * what is here, and only words of an answer that arrived in the meantime are kept (DUO-16, EVENT-02).
 */
export const EMPTY = Object.freeze({ data: null, voices: {}, line: 'connecting', gone: null, late: 0 });

const OVER = ['completed', 'cancelled', 'expired'];
const WORKING = ['uploading', 'transcribing', 'analyzing', 'generating_response', 'generating_audio'];

const patchTurn = (state, id, change) => ({
  ...state,
  data: {
    ...state.data,
    turns: state.data.turns.map((turn) => (turn.id === id ? { ...turn, ...change(turn) } : turn)),
  },
});

/** Sentences of an answer by their place, so a repeated or late one cannot show twice. */
const joined = (sentences) =>
  Object.keys(sentences)
    .map(Number)
    .toSorted((a, b) => a - b)
    .map((index) => sentences[index])
    .join(' ');

/** What came in while the full look was on its way. */
function merge(state, data) {
  const turns = data.turns.map((turn) => {
    const live = state.voices[turn.id];
    if (!live?.sentences || turn.state !== 'generating_response') return turn;
    const text = joined(live.sentences);
    return text.length > turn.content.length ? { ...turn, content: text } : turn;
  });
  const late = new Date(data.server_time).getTime() - Date.now();
  return { ...state, data: { ...data, turns }, late };
}

/** @param {typeof EMPTY} state @param {{type: string, [key: string]: any}} action */
export function reduceRoom(state, action) {
  if (action.type === 'line') return { ...state, line: action.line };
  if (action.type === 'gone') return { ...state, gone: action.failure };
  if (action.type === 'look') return merge(state, action.data);
  if (action.type === 'turn') {
    if (!state.data) return state;
    const others = state.data.turns.filter(({ id }) => id !== action.turn.id);
    const turns = [...others, action.turn].toSorted((a, b) => a.sequence_number - b.sequence_number);
    return { ...state, data: { ...state.data, turns } };
  }
  const { event, data } = action.event;
  if (event === 'state') return merge(state, data);
  if (!state.data) return state;
  const voice = state.voices[data.turn_id] ?? { sentences: {} };
  switch (event) {
    case 'turn.stage':
      return patchTurn(state, data.turn_id, () => ({ state: data.stage }));
    case 'turn.transcript':
      return patchTurn(state, data.turn_id, () => ({ content: data.text }));
    case 'turn.failed':
      return patchTurn(state, data.turn_id, () => ({
        state: 'failed',
        error_code: data.code,
        retryable: data.retryable,
      }));
    case 'reply.delta': {
      const sentences = { ...voice.sentences, [data.index]: data.text };
      const next = { ...state, voices: { ...state.voices, [data.turn_id]: { sentences } } };
      return patchTurn(next, data.turn_id, (turn) => {
        const text = joined(sentences);
        // After a reload the first sentences are in the turn already, and only the later ones come as events.
        return { content: sentences[0] || !turn.content ? text : `${turn.content} ${data.text}` };
      });
    }
    case 'reply.replace': {
      const next = { ...state, voices: { ...state.voices, [data.turn_id]: { sentences: {} } } };
      return patchTurn(next, data.turn_id, () => ({ content: data.text }));
    }
    case 'audio.ready':
      return patchTurn(state, data.turn_id, (turn) => ({
        audio: [
          ...turn.audio.filter(({ index }) => index !== data.index),
          { index: data.index, url: data.url, duration_ms: data.duration_ms },
        ].toSorted((a, b) => a.index - b.index),
      }));
    case 'speaker.next': {
      const { live } = state.data;
      if (!live?.group) return state;
      const next = data.participant === 'nobody' ? null : data.participant;
      const group = {
        ...live.group,
        next,
        window_ends_at: data.window_ends_at,
        hand_raised: next !== 'user' && live.group.hand_raised,
      };
      return { ...state, data: { ...state.data, live: { ...live, group } } };
    }
    case 'debate.status':
      return { ...state, data: { ...state.data, debate: { ...state.data.debate, status: data.status } } };
    case 'evaluation.stage':
      return {
        ...state,
        data: { ...state.data, evaluation: { ...state.data.evaluation, status: 'running', stage: data.stage } },
      };
    default:
      return state;
  }
}

/** After these the server knows more than the event says: a new turn, whose turn it is, which round, what is offered. */
export const LOOK_AGAIN = new Set([
  'turn.stage',
  'turn.transcript',
  'turn.ready',
  'turn.failed',
  'speaker.next',
  'debate.status',
  'evaluation.ready',
]);

/** @param {{event: string, data: any}} event */
export const isLast = ({ event, data }) =>
  event === 'evaluation.ready' || (event === 'state' && OVER.includes(data.debate.status));

/** @param {any[]} turns */
export const lastOf = (turns, participant) =>
  turns.findLast((turn) => turn.participant === participant && turn.state !== 'cancelled');

/**
 * What the system is doing right now, in one word (ROOM-01, DUO-11).
 * @param {any[]} turns @returns {'sending' | 'listening' | 'thinking' | 'failed' | 'idle'}
 */
export function stageOf(turns) {
  const last = turns.findLast(({ state }) => state !== 'cancelled');
  if (!last) return 'idle';
  if (last.state === 'failed') return 'failed';
  if (last.state === 'uploading') return 'sending';
  if (['transcribing', 'analyzing'].includes(last.state)) return last.input_type === 'voice' ? 'listening' : 'thinking';
  return WORKING.includes(last.state) ? 'thinking' : 'idle';
}
