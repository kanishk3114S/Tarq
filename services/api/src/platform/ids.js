import { randomBytes } from 'node:crypto';

const REQUEST_ID = /^req_[A-Za-z0-9_-]{16,64}$/;

/** @returns {string} A new request id. */
export const newRequestId = () => `req_${randomBytes(12).toString('hex')}`;

/**
 * Keep a well-formed incoming request id, otherwise make a new one, so a client cannot inject text into logs.
 * @param {unknown} value
 */
export const requestIdFrom = (value) => (typeof value === 'string' && REQUEST_ID.test(value) ? value : newRequestId());

/**
 * @param {string} prefix Three letters, for example `skj`.
 * @returns {string} An unguessable resource id.
 */
export const newResourceId = (prefix) => `${prefix}_${randomBytes(16).toString('hex')}`;
