import { AppError } from '../../platform/errors.js';
import { wordsOf } from '../../platform/words.js';

/**
 * SOLO: one speech, and up to three goes at it (PRD 14).
 * @param {any} dependencies `conclude` ends a debate that was only waiting for these words.
 */
export function createSolo({ debates, turns, limits, conclude }) {
  return {
    /** @param {any} debate @param {any} _body @param {import('mongoose').ClientSession} session */
    async admit(debate, _body, session) {
      if ((await turns.heard(debate._id, session)) >= limits.solo.takes) {
        throw new AppError(
          'QUOTA_EXCEEDED',
          'You have used every take of this debate. Get your report or write instead.',
        );
      }
      await turns.supersede(debate._id, session);
      return { round: null, is_closing: false };
    },
    /** @param {any} debate @param {any} turn @param {string} requestId @param {import('mongoose').ClientSession} session */
    async words(debate, turn, requestId, session) {
      await turns.update(turn._id, { state: 'completed', is_open: false }, session);
      const enough = wordsOf(turn.content).length >= limits.scoring.min_words;
      const next = await debates.touch(debate._id, { enough_words: enough }, session);
      if (next?.status === 'ending') await conclude(next, requestId, session);
    },
    /** There is nobody who answers. */
    async reply() {
      throw new AppError('BAD_REQUEST', 'There is no answer to repeat.');
    },
  };
}
