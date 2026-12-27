import { newRequestId } from './request-id.js';

/** What went wrong, in the same shape as the api's error envelope (PRD 41.1). */
export class ApiError extends Error {
  /** @param {{code: string, message: string, retryable?: boolean, requestId: string | null, status?: number}} fields */
  constructor({ code, message, retryable = false, requestId, status = 0 }) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.retryable = retryable;
    this.requestId = requestId;
    this.status = status;
  }
}

/**
 * @param {{baseUrl: string, fetchImpl?: typeof fetch, timeoutMs?: number}} options
 */
export function createApi({ baseUrl, fetchImpl = (...args) => fetch(...args), timeoutMs = 15_000 }) {
  /**
   * @param {string} path
   * @param {{method?: string, body?: object, idempotencyKey?: string, signal?: AbortSignal}} [options]
   */
  async function request(path, { method = 'GET', body, idempotencyKey, signal } = {}) {
    const requestId = newRequestId();
    const timeout = AbortSignal.timeout(timeoutMs);
    let response;
    let payload;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        method,
        headers: {
          accept: 'application/json',
          'x-request-id': requestId,
          ...(body && { 'content-type': 'application/json' }),
          ...(idempotencyKey && { 'idempotency-key': idempotencyKey }),
        },
        body: body && JSON.stringify(body),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      payload = await response.json();
    } catch {
      if (signal?.aborted) throw signal.reason;
      if (response)
        throw new ApiError({
          code: 'BAD_RESPONSE',
          message: 'The server sent something we could not read.',
          retryable: true,
          requestId,
          status: response.status,
        });
      throw new ApiError({
        code: timeout.aborted ? 'TIMEOUT' : 'NETWORK',
        message: timeout.aborted
          ? 'The server took too long to answer.'
          : 'We could not reach TARQ. Check your connection.',
        retryable: true,
        requestId,
      });
    }
    if (!response.ok) {
      const error = payload?.error;
      throw new ApiError({
        code: error?.code ?? 'BAD_RESPONSE',
        message: error?.message ?? 'The server sent something we could not read.',
        retryable: error?.retryable ?? false,
        requestId: payload?.meta?.request_id ?? requestId,
        status: response.status,
      });
    }
    return { data: payload.data, requestId: payload.meta?.request_id ?? requestId, status: response.status };
  }
  return { request };
}
