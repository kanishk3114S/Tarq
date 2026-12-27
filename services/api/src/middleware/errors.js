import mongoose from 'mongoose';
import { AppError } from '../platform/errors.js';
import { sendError } from '../platform/envelope.js';

const MONGO_OUTAGES = new Set([
  'MongoServerSelectionError',
  'MongoNetworkError',
  'MongoNetworkTimeoutError',
  'MongoNotConnectedError',
  'MongoTopologyClosedError',
]);
const isOutage = (error) =>
  MONGO_OUTAGES.has(error?.name) ||
  error instanceof mongoose.Error.MongooseServerSelectionError ||
  error?.name === 'MaxRetriesPerRequestError' ||
  ['Command timed out', 'Connection is closed.'].includes(error?.message);

/** @type {import('express').RequestHandler} */
export const notFound = (_req, _res, next) => next(new AppError('NOT_FOUND', "We couldn't find that."));

/** @param {any} error @returns {AppError} */
function toAppError(error) {
  if (error instanceof AppError) return error;
  if (error?.type === 'entity.too.large') return new AppError('FILE_TOO_LARGE', 'That request is too large.');
  if (
    error?.type?.startsWith?.('entity.') ||
    error?.type === 'encoding.unsupported' ||
    error?.type === 'charset.unsupported'
  ) {
    return new AppError('BAD_REQUEST', "We couldn't read that request.");
  }
  if (error instanceof URIError) return new AppError('NOT_FOUND', "We couldn't find that.");
  if (isOutage(error)) {
    return new AppError('SERVICE_UNAVAILABLE', "TARQ can't reach its storage right now. Try again in a minute.", {
      retryable: true,
      cause: error,
    });
  }
  return new AppError('INTERNAL_ERROR', 'Something broke on our side. Nothing you typed was lost.', {
    retryable: true,
    cause: error,
  });
}

/**
 * The one place errors become responses. Causes are logged and never sent.
 * @param {import('pino').Logger} logger
 * @returns {import('express').ErrorRequestHandler}
 */
export const errorHandler = (logger) => (error, _req, res, next) => {
  const appError = toAppError(error);
  if (appError.status >= 500) {
    logger.error({
      event: 'http.error',
      request_id: res.locals.requestId,
      code: appError.code,
      err: appError.cause ?? appError,
    });
  }
  if (res.headersSent) return next(error);
  return sendError(res, appError);
};
