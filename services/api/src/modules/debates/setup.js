import { AppError } from '../../platform/errors.js';
import { recommend } from '../users/profile.js';
import { MODES } from './model.js';

const invalid = (field, issue, message) => new AppError('VALIDATION_ERROR', message, { details: [{ field, issue }] });
/** The debate settings page allows more than a debate does (PRD 13). */
const between = (value, low, high) => Math.min(high, Math.max(low, value));

const profileConfig = {
  solo: (user, limits) => ({ length_minutes: recommend(user).minutes ?? limits.solo.default_minutes }),
  duo: (user, limits) => ({
    rounds: limits.duo.default_rounds,
    personality: user.settings.debate.personality,
    voice: null,
    speed: between(user.settings.debate.speed, 0.8, 1.2),
  }),
  group: (_user, limits) => ({ rounds: limits.group.default_rounds, agent_voice: false }),
};

/**
 * SETUP-01: the last debate in this mode, then what the person told us, then our own defaults.
 * @param {any} user @param {Record<string, any>} lastByMode @param {any} limits
 */
export const setupFor = (user, lastByMode, limits) =>
  Object.fromEntries(
    MODES.map((mode) => {
      const last = lastByMode[mode];
      return [
        mode,
        {
          available: limits.lifecycle.available_modes.includes(mode),
          from: last ? 'last_debate' : 'profile',
          defaults: {
            user_position: last?.user_position ?? 'for',
            difficulty: last?.difficulty ?? user.settings.debate.difficulty,
            language: last?.language ?? user.debate_language,
            input_mode: last?.input_mode ?? 'voice',
            // Always the saved preference, so an old choice cannot switch recording on again (REC-02).
            keep_audio: user.settings.privacy.keep_audio,
            config: last?.config ?? profileConfig[mode](user, limits),
          },
        },
      ];
    }),
  );

/** What a contract cannot say: rules between two fields. @param {{mode: string, user_position: string, config: any, topic: {sensitivity: string}}} debate @param {string[]} voices The ones that were reviewed (TTS-04). */
export function assertPossible({ mode, user_position: position, config, topic }, voices) {
  if (mode !== 'duo') return;
  if (position === 'explore') throw invalid('user_position', 'enum', 'Pick a side. DUO needs one.');
  if (config.voice !== null && !voices.includes(config.voice))
    throw invalid('config.voice', 'unknown', 'That voice is not available.');
  if (topic.sensitivity === 'careful' && config.personality === 'aggressive') {
    throw invalid('config.personality', 'careful_topic', 'This topic needs a calmer opponent. Pick another style.');
  }
}
