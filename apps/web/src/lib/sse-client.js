import { newRequestId } from './request-id.js';

const BACKOFF_MS = [1000, 2000, 5000, 10_000];
const POLL_AFTER_MS = 30_000;
/** The server beats every 15 s. Two missed beats and a little slack mean the line is dead. */
const SILENCE_MS = 40_000;
export const KNOWN_EVENTS = new Set([
  'state',
  'turn.stage',
  'turn.transcript',
  'reply.delta',
  'reply.replace',
  'audio.ready',
  'turn.ready',
  'turn.failed',
  'speaker.next',
  'debate.status',
  'evaluation.stage',
  'evaluation.ready',
  'done',
  'heartbeat',
]);

/** Split a byte stream into events. Follows the HTML standard for the fields we use: id, event and data. */
export async function* parseEvents(stream) {
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  let event = { id: null, event: 'message', data: [] };
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      buffer += value;
      let end;
      while ((end = buffer.search(/\r\n|\n|\r(?!$)/)) !== -1) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + (buffer.startsWith('\r\n', end) ? 2 : 1));
        if (line === '') {
          if (event.data.length) yield { ...event, data: event.data.join('\n') };
          event = { id: null, event: 'message', data: [] };
          continue;
        }
        const colon = line.indexOf(':');
        if (colon === 0) continue;
        const field = colon === -1 ? line : line.slice(0, colon);
        const text = colon === -1 ? '' : line.slice(colon + 1).replace(/^ /, '');
        if (field === 'data') event.data.push(text);
        else if (field === 'id' || field === 'event') event[field] = text;
      }
    }
  } finally {
    reader.cancel().catch(() => {});
  }
}

const isAfter = (id, last) => {
  if (!id || !last) return true;
  const [time, count] = id.split('-').map(Number);
  const [lastTime, lastCount] = last.split('-').map(Number);
  return time > lastTime || (time === lastTime && count > lastCount);
};

/**
 * Follow a topic until it ends (EVENT-01 to EVENT-04). Reconnects with the last id it saw, drops repeats and
 * unknown events, and falls back to polling when the stream stays down for 30 seconds.
 *
 * @param {{
 *   url: string,
 *   onEvent: (event: {id: string | null, event: string, data: any}) => void,
 *   onStatus?: (status: 'connecting' | 'live' | 'reconnecting' | 'polling' | 'closed') => void,
 *   onFatal?: (failure: {status: number, requestId: string}) => void,
 *   isTerminal: (event: {event: string, data: any}) => boolean,
 *   poll?: (signal: AbortSignal) => Promise<{event: string, data: any}>,
 *   fetchImpl?: typeof fetch,
 *   random?: () => number,
 *   now?: () => number,
 * }} options
 * @returns {{close: () => void, drop: () => void}} `drop` cuts the connection once, to show recovery on /dev/skeleton
 */
export function followEvents({
  url,
  onEvent,
  onStatus = () => {},
  onFatal = () => {},
  isTerminal,
  poll,
  fetchImpl = (...args) => fetch(...args),
  random = Math.random,
  now = Date.now,
}) {
  const closing = new AbortController();
  let lastId = '';
  let attempt = 0;
  let downSince = 0;
  let connection = new AbortController();
  let status = '';

  const setStatus = (next) => {
    if (next !== status) onStatus((status = next));
  };
  const close = () => {
    if (closing.signal.aborted) return;
    closing.abort();
    setStatus('closed');
  };
  /** @returns {boolean} true when nothing more will come */
  const deliver = (event) => {
    if (closing.signal.aborted) return true;
    // A full state replaces everything, so it is always taken. Any other event must be newer than the last one.
    if (event.event !== 'state' && !isAfter(event.id, lastId)) return false;
    if (event.id) lastId = event.id;
    if (!KNOWN_EVENTS.has(event.event) || event.event === 'heartbeat') return false;
    onEvent(event);
    if (!isTerminal(event)) return false;
    close();
    return true;
  };
  const pause = (ms) =>
    new Promise((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        closing.signal.removeEventListener('abort', finish);
        resolve(undefined);
      };
      const timer = setTimeout(finish, ms);
      closing.signal.addEventListener('abort', finish);
    });

  /** @returns {Promise<boolean>} true when following is over */
  async function connectOnce() {
    connection = new AbortController();
    const current = connection;
    let silence = setTimeout(() => current.abort(), SILENCE_MS);
    const requestId = newRequestId();
    try {
      const response = await fetchImpl(url, {
        headers: { accept: 'text/event-stream', 'x-request-id': requestId, ...(lastId && { 'last-event-id': lastId }) },
        cache: 'no-store',
        signal: AbortSignal.any([closing.signal, current.signal]),
      });
      if (!response.ok || !response.body) {
        await response.body?.cancel();
        if (response.status >= 400 && response.status < 500 && ![408, 429].includes(response.status)) {
          onFatal({ status: response.status, requestId });
          close();
          return true;
        }
        return false;
      }
      setStatus('live');
      attempt = 0;
      downSince = 0;
      for await (const { id, event, data } of parseEvents(response.body)) {
        clearTimeout(silence);
        silence = setTimeout(() => current.abort(), SILENCE_MS);
        let parsed;
        try {
          parsed = JSON.parse(data);
        } catch {
          continue; // One unreadable event must not end the stream. The next state corrects it.
        }
        if (deliver({ id, event, data: parsed })) return true;
      }
      return false;
    } catch {
      return closing.signal.aborted; // A dropped line. The caller decides when to try again.
    } finally {
      clearTimeout(silence);
    }
  }

  async function follow() {
    setStatus('connecting');
    while (!closing.signal.aborted) {
      if (await connectOnce()) return;
      if (closing.signal.aborted) return;
      downSince ||= now();
      const polling = poll && now() - downSince >= POLL_AFTER_MS;
      setStatus(polling ? 'polling' : 'reconnecting');
      if (polling) {
        try {
          if (deliver({ id: null, ...(await poll(closing.signal)) })) return;
        } catch {
          // Still offline. The next round tries both ways again.
        }
      }
      const base = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)];
      attempt += 1;
      await pause(base * (0.8 + random() * 0.4));
    }
  }
  void follow();
  return { close, drop: () => connection.abort() };
}
