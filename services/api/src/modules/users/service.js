import { inTransaction, isDuplicate } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { safeTimezone } from '../auth/registration.js';
import { isReserved } from './usernames.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const RETENTION_DAYS = { 7: 7, 30: 30, 90: 90, forever: Infinity };
/** Which optional switch records which consent (SET-04). */
const CONSENT_OF = { keep_audio: 'audio_retention', improvement: 'improvement' };

const taken = () => new AppError('USERNAME_TAKEN', 'That username is taken. Try another.');
const invalid = (field, issue, message) => new AppError('VALIDATION_ERROR', message, { details: [{ field, issue }] });
const isCountry = (code) => new Intl.DisplayNames('en', { type: 'region', fallback: 'none' }).of(code) !== undefined;

/**
 * Profile, onboarding and settings (PRD 19).
 * @param {{db: any, users: any, consents: any, limits: any, logger: import('pino').Logger, recordings: {countExpiring: (userId: any, days: number) => Promise<number>, retime: (userId: any, setting: string) => Promise<void>}}} dependencies
 * `recordings.countExpiring` says how many recordings a shorter retention would delete. `retime` applies the new time to those that exist.
 */
export function createUserService({ db, users, consents, limits, voices, logger, recordings }) {
  function usernameChange(user, wanted) {
    const username = wanted.toLowerCase();
    if (username === user.username) return {};
    if (isReserved(username)) throw taken();
    const changedAt = user.username_changed_at?.getTime() ?? -Infinity;
    if (Date.now() - changedAt < limits.username_change_days * DAY_MS) {
      throw invalid(
        'username',
        'too_soon',
        `You can change your username once every ${limits.username_change_days} days.`,
      );
    }
    return { username, username_changed_at: new Date() };
  }

  return {
    /** @param {any} user @param {any} body */
    async update(user, { username, timezone, ...changes }) {
      if (changes.country && !isCountry(changes.country)) {
        throw invalid('country', 'unknown', 'Pick a country from the list.');
      }
      if (timezone && safeTimezone(timezone) === 'UTC' && timezone !== 'UTC') {
        throw invalid('timezone', 'unknown', 'Pick a time zone from the list.');
      }
      const all = {
        ...changes,
        ...(timezone ? { timezone } : {}),
        ...(username ? usernameChange(user, username) : {}),
      };
      try {
        return await users.update(user._id, all);
      } catch (error) {
        if (isDuplicate(error, 'username')) throw taken();
        throw error;
      }
    },

    /** Each step is saved on its own, and any of them can be skipped (ONB-01). @param {any} user @param {any} body */
    onboard: (user, { status, step, difficulty, ...answers }) =>
      users.update(user._id, {
        ...answers,
        'onboarding.status': status,
        'onboarding.step': step,
        ...(difficulty ? { 'settings.debate.difficulty': difficulty } : {}),
      }),

    /** @param {any} user @param {any} body */
    async changeSettings(user, { confirm_deletes: confirmed, ...changes }) {
      if (changes.debate?.voice && !voices.includes(changes.debate.voice))
        throw invalid('debate.voice', 'unknown', 'That voice is not available.');
      const wanted = changes.privacy?.audio_retention;
      if (wanted && RETENTION_DAYS[wanted] < RETENTION_DAYS[user.settings.privacy.audio_retention]) {
        const count = await recordings.countExpiring(user._id, RETENTION_DAYS[wanted]);
        if (count > 0 && confirmed !== count) {
          throw new AppError('CONSENT_REQUIRED', 'This deletes recordings. Confirm it first.', {
            details: [{ field: 'privacy.audio_retention', issue: `deletes:${count}` }],
          });
        }
      }
      const given = Object.entries(changes.privacy ?? {}).filter(
        ([field, value]) => field in CONSENT_OF && value !== user.settings.privacy[field],
      );
      const saved = await inTransaction(db, async (session) => {
        if (given.length) {
          await consents.add(
            given.map(([field, granted]) => ({
              user_id: user._id,
              purpose: CONSENT_OF[field],
              granted,
              document_version: limits.privacy_version,
              source: 'settings',
            })),
            session,
          );
          logger.info({
            event: 'consent.changed',
            user_id: String(user._id),
            purposes: given.map(([f]) => CONSENT_OF[f]),
          });
        }
        return users.updateSettings(user._id, changes, session);
      });
      if (wanted && wanted !== user.settings.privacy.audio_retention) await recordings.retime(user._id, wanted);
      return saved;
    },
  };
}
