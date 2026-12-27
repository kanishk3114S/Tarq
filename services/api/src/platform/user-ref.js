import { createHmac } from 'node:crypto';

/**
 * ARCH-03: the only form in which Python ever sees a user.
 * @param {string} userId
 * @param {string} secret
 */
export const userRef = (userId, secret) => `usr_${createHmac('sha256', secret).update(userId).digest('hex')}`;
