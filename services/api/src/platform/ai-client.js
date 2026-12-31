import { AppError } from './errors.js';
import { CircuitBreaker } from './circuit-breaker.js';
import { checkContract } from './contracts.js';
import { readNdjson } from './ndjson.js';
import { signRequest } from './signature.js';

const FIRST_BYTE_TIMEOUT_MS = 8000;

const unavailable = (cause) =>
  new AppError('SERVICE_UNAVAILABLE', 'This is taking a short break. Try again in a minute.', {
    retryable: true,
    cause,
  });

/**
 * One signed question to the ai service, so a broken connection is named in the log when a process starts and not only
 * when somebody's debate fails. Says the address and the answer, never a key or the value of a query.
 * @param {{url: string, hmacKey: string, logger: {info: Function, error: Function}, fetchImpl?: typeof fetch, now?: () => number}} options
 */
export async function reportAiLink({ url, hmacKey, logger, fetchImpl = fetch, now = Date.now }) {
  let address = {};
  try {
    const base = new URL(url);
    address = {
      protocol: base.protocol,
      host: base.host,
      path: base.pathname,
      query_names: [...base.searchParams.keys()],
    };
    const path = `${base.pathname.replace(/\/$/, '')}/health/ready`;
    const timestamp = String(now());
    const response = await fetchImpl(`${base.origin}${path}`, {
      redirect: 'manual',
      signal: AbortSignal.timeout(FIRST_BYTE_TIMEOUT_MS),
      headers: {
        'x-tarq-timestamp': timestamp,
        'x-tarq-signature': signRequest({ key: hmacKey, method: 'GET', path, timestamp, body: '' }),
      },
    });
    const type = response.headers.get('content-type') ?? '';
    await response.body?.cancel();
    const ok = response.status === 200;
    logger[ok ? 'info' : 'error']({
      event: ok ? 'ai.reachable' : 'ai.refused',
      status: response.status,
      type,
      ...address,
    });
  } catch (error) {
    logger.error({ event: 'ai.unreachable', err: error, ...address });
  }
}

/**
 * The only way Node talks to Python. Signs every call and checks every line that comes back.
 * @param {{url: string, hmacKey: string, breaker?: CircuitBreaker, fetchImpl?: typeof fetch, now?: () => number}} options
 */
export function createAiClient({ url, hmacKey, breaker = new CircuitBreaker(), fetchImpl = fetch, now = Date.now }) {
  /**
   * @param {{path: string, body?: object, contract: string, requestId: string, signal: AbortSignal, method?: string, firstByteMs?: number}} call `firstByteMs` for answers that come only when all the work is done.
   * @returns {AsyncGenerator<any>} Lines that passed `contract`.
   */
  async function* stream({
    path,
    body = {},
    contract,
    requestId,
    signal,
    method = 'POST',
    firstByteMs = FIRST_BYTE_TIMEOUT_MS,
  }) {
    if (!breaker.tryAcquire()) throw unavailable(new Error('Circuit breaker is open for the ai service'));
    const text = JSON.stringify(body);
    const timestamp = String(now());
    const firstByte = new AbortController();
    const timer = setTimeout(() => firstByte.abort(new Error('ai service sent no first byte')), firstByteMs);
    let healthy = false;
    const base = new URL(url);
    if (base.search) throw unavailable(new Error('AI_SERVICE_URL must not contain a query string'));
    const signedPath = `${base.pathname.replace(/\/$/, '')}${path}`;
    const targetUrl = `${base.origin}${signedPath}`;
    try {
      const response = await fetchImpl(targetUrl, {
        method,
        redirect: 'error',
        signal: AbortSignal.any([signal, firstByte.signal]),
        headers: {
          'content-type': 'application/json',
          'x-request-id': requestId,
          'x-tarq-timestamp': timestamp,
          'x-tarq-signature': signRequest({ key: hmacKey, method, path: signedPath, timestamp, body: text }),
        },
        body: text,
      });
      if (!response.ok || !response.body) {
        await response.body?.cancel();
        throw unavailable(new Error(`ai service answered ${response.status}`));
      }
      for await (const line of readNdjson(response.body)) {
        clearTimeout(timer);
        const { valid, issues } = checkContract(contract, line);
        if (!valid) throw unavailable(new Error(`ai line broke contract ${contract}: ${JSON.stringify(issues)}`));
        healthy = true;
        yield line;
      }
    } catch (error) {
      healthy = false;
      if (error instanceof AppError || signal.aborted) throw error;
      throw unavailable(error);
    } finally {
      clearTimeout(timer);
      breaker.record(healthy);
    }
  }
  /** For routes that answer once. @param {Parameters<typeof stream>[0]} call @returns {Promise<any>} */
  async function ask(call) {
    for await (const line of stream(call)) return line;
    throw unavailable(new Error('ai service sent an empty answer'));
  }
  return { stream, ask, breaker };
}
