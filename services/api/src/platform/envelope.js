/**
 * Send a success envelope (PRD 41.1).
 * @param {import('express').Response} res
 * @param {object} data
 * @param {{status?: number, nextCursor?: string | null}} [options]
 */
export function sendData(res, data, { status = 200, nextCursor = null } = {}) {
  res.status(status).json({
    success: true,
    data,
    meta: { request_id: res.locals.requestId, next_cursor: nextCursor },
  });
}

/**
 * Send an error envelope (PRD 41.1).
 * @param {import('express').Response} res
 * @param {import('./errors.js').AppError} error
 */
export function sendError(res, error) {
  if (error.retryAfter) res.set('Retry-After', String(error.retryAfter));
  res.status(error.status).json({
    success: false,
    error: { code: error.code, message: error.message, details: error.details, retryable: error.retryable },
    meta: { request_id: res.locals.requestId },
  });
}
