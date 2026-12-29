import { ApiError } from './api.js';
import { joinFiles } from './wav.js';

const TRIES = 5;
const FIRST_WAIT_MS = 1000;
const LONGEST_WAIT_MS = 16_000;

/** PUT with progress. `fetch` cannot say how far an upload is. @returns {Promise<void>} */
export function putFile({ url, headers }, blob, { onProgress = () => {}, signal } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const request = new XMLHttpRequest();
    const fail = (code, status = 0) =>
      reject(new ApiError({ code, message: 'The upload stopped.', requestId: null, status, retryable: true }));
    const abort = () => request.abort();
    request.open('PUT', url);
    Object.entries(headers).forEach(([name, value]) => request.setRequestHeader(name, value));
    request.upload.onprogress = ({ loaded, total }) => total && onProgress(loaded / total);
    request.onload = () => (request.status < 300 ? resolve() : fail('NETWORK', request.status));
    request.onerror = request.ontimeout = () => fail('NETWORK');
    request.onabort = () => reject(signal?.reason ?? new DOMException('Cancelled', 'AbortError'));
    request.onloadend = () => signal?.removeEventListener('abort', abort);
    signal?.addEventListener('abort', abort);
    request.send(blob);
  });
}

const hex = (bytes) => Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');

/** Waits, but not longer than it takes to get the connection back. */
export const waitForLine = (ms, signal) =>
  new Promise((resolve, reject) => {
    const finish = () => {
      clearTimeout(timer);
      window.removeEventListener('online', finish);
      signal?.removeEventListener('abort', stop);
      resolve(undefined);
    };
    const stop = () => {
      finish();
      reject(signal.reason);
    };
    const timer = setTimeout(finish, ms);
    window.addEventListener('online', finish);
    signal?.addEventListener('abort', stop);
  });

/** The sound of a take as one file. @param {any} store @param {import('./local-audio.js').Take} take */
export async function fileOf(store, take) {
  const files = await store.parts(take);
  if (files.length === 1) return { blob: files[0], duration_ms: Math.max(1, Math.round(take.elapsed_ms)) };
  return joinFiles(files);
}

const lost = (error) =>
  error instanceof ApiError && (error.retryable || error.code === 'NETWORK' || error.status >= 500);

/**
 * `path` is where it goes and `item` what the answer calls it: a turn of the debate unless somebody says otherwise.
 *
 * From the copy on this device to a turn the server works on (UPLOAD-01 to UPLOAD-03). A lost connection is waited for
 * and nobody has to speak again. While the browser knows it is offline, no try is used up.
 * @param {{request: (path: string, options?: any) => Promise<{data: any}>, store: any, take: import('./local-audio.js').Take,
 *   debateId: string, path?: string, item?: string, longest_ms: number, closing?: boolean, about?: object, onProgress?: (part: number) => void,
 *   onOffline?: (offline: boolean) => void, signal?: AbortSignal, put?: typeof putFile, wait?: typeof waitForLine}} options
 */
export async function sendTake({
  request,
  store,
  take,
  debateId,
  path = `/debates/${debateId}/turns`,
  item = 'turn',
  longest_ms: longest,
  closing = false,
  about = {},
  onProgress = () => {},
  onOffline = () => {},
  signal,
  put = putFile,
  wait = waitForLine,
}) {
  const { blob, duration_ms: length } = await fileOf(store, take);
  const body = {
    input_type: 'voice',
    mime_type: blob.type,
    size_bytes: blob.size,
    duration_ms: Math.min(Math.max(1, length), longest),
    checksum: hex(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())),
    ...(closing && { is_closing: true }),
    ...about,
  };
  let key = crypto.randomUUID();
  let made = null;
  let sent = false;
  for (let attempt = 1; ;) {
    signal?.throwIfAborted();
    try {
      if (!made) {
        ({ data: made } = await request(path, { method: 'POST', body, idempotencyKey: key, signal }));
        await store.change(take.id, { turn_id: made[item].id });
      }
      onOffline(false);
      if (!sent && made.upload) await put(made.upload, blob, { onProgress, signal });
      sent = true;
      onProgress(1);
      return (await request(`${path}/${made[item].id}/submit`, { method: 'POST', body: {}, signal })).data;
    } catch (error) {
      if (signal?.aborted || !lost(error) || attempt >= TRIES) throw error;
      // The address was only good for ten minutes. Ask for a new one.
      if (!sent && error.status >= 400 && error.status < 500) {
        made = null;
        key = crypto.randomUUID();
      }
      const offline = !navigator.onLine;
      onOffline(offline);
      if (!offline) attempt += 1;
      await wait(Math.min(LONGEST_WAIT_MS, FIRST_WAIT_MS * 2 ** (attempt - 1)), signal);
    }
  }
}
