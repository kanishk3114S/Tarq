import { UnrecoverableError } from 'bullmq';
import { open, seal } from '../../platform/crypto.js';
import { newResourceId } from '../../platform/ids.js';
import { SIGNALS } from '../alerts/signals.js';
import { renderEmail } from './templates.js';

const URGENT = 1;

/**
 * Outgoing email. A job carries one encrypted message, never a readable address or code (JOB-02).
 * @param {{queues: any, outbox: any, transport: ReturnType<typeof import('../../platform/email.js').createEmail>, secret: string, signals: any, logger: import('pino').Logger}} dependencies
 */
export function createMailer({ queues, outbox, transport, secret, signals, logger }) {
  const jobFor = ({ to, template, data, expiresAt = null, unsubscribe }, requestId) => {
    const id = newResourceId('eml');
    const expires = expiresAt?.toISOString() ?? null;
    const sealed = seal({ to, template, data, expires_at: expires, unsubscribe }, secret);
    return { job_id: `email.${id}`, payload: { request_id: requestId, resource_id: id, sealed } };
  };
  return {
    /** For codes, whose own state lives in Redis too. @param {{to: string, template: string, data: object, expiresAt?: Date}} message @param {string} requestId */
    async sendCode(message, requestId) {
      const { job_id: jobId, payload } = jobFor(message, requestId);
      await queues.email.add('send', payload, { jobId, priority: URGENT });
    },
    /** For notices about a saved change: sent only if the change is saved (JOB-06). @param {{to: string, template: string, data?: object, unsubscribe?: string}} message `unsubscribe` is where one click says no (NOTIF-01). @param {string} requestId @param {import('mongoose').ClientSession} session */
    notify: ({ data = {}, ...message }, requestId, session) =>
      outbox.add({ queue: 'email', name: 'send', ...jobFor({ ...message, data }, requestId) }, session),

    /** Send one job. A code that has expired in the queue is dropped. @param {{request_id: string, resource_id: string, sealed: string}} payload */
    async deliver({ request_id: requestId, resource_id: id, sealed }) {
      let message;
      try {
        message = open(sealed, secret);
      } catch (cause) {
        throw new UnrecoverableError(`Email ${id} cannot be opened: ${cause.code ?? cause.name}`);
      }
      // Asking for a code for an unknown address queues this, so both cases take the same time.
      if (message.template === 'none') return;
      if (message.expires_at && new Date(message.expires_at) <= new Date()) {
        logger.warn({ event: 'message.expired', request_id: requestId, resource_id: id });
        return;
      }
      const headers = message.unsubscribe && {
        'List-Unsubscribe': `<${message.unsubscribe}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      };
      const isCode = message.template === 'code';
      try {
        await transport.send({ to: message.to, messageId: `<${id}@tarq>`, headers, ...renderEmail(message) });
      } catch (error) {
        if (isCode) signals.note(SIGNALS.codesFailed);
        throw error;
      }
      if (isCode) signals.note(SIGNALS.codesSent);
      logger.info({ event: 'message.sent', request_id: requestId, resource_id: id, template: message.template });
    },
  };
}
