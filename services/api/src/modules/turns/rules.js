import { AppError } from '../../platform/errors.js';

const MB = 1024 * 1024;
/** A recorder stops a little late, and a container adds a little time. */
const SLACK_SECONDS = 5;
const MORE_TIME = 1.5;

/** A11Y-08. @param {{settings: any}} user */
export const timeFactor = (user) => (user.settings.accessibility.more_time ? MORE_TIME : 1);

/** What one turn may hold (PRD 8.2, 8.3). @param {any} debate @param {any} limits @param {boolean} closing */
export function turnLimits(debate, limits, closing = false) {
  const factor = debate.time_factor ?? 1;
  if (debate.mode === 'solo') {
    const seconds = debate.config.length_minutes * 60 * factor + limits.solo.grace_seconds + SLACK_SECONDS;
    return { characters: limits.solo.text_characters, bytes: limits.solo.upload_mb * MB, seconds };
  }
  if (debate.mode === 'group') {
    const { group } = limits;
    const [seconds, characters] = closing
      ? [group.closing_seconds, group.closing_characters]
      : [group.voice_turn_seconds_max, group.text_characters];
    return { characters, bytes: group.upload_mb * MB, seconds: seconds * factor + SLACK_SECONDS };
  }
  const longest = closing ? limits.duo.closing_seconds : limits.duo.voice_turn_seconds_max;
  const seconds = longest * factor + SLACK_SECONDS;
  return { characters: limits.duo.text_characters, bytes: limits.duo.upload_mb * MB, seconds };
}

/** @param {any} body A turn that already matches its contract. @param {ReturnType<typeof turnLimits>} allowed */
export function assertFits(body, allowed) {
  if (body.input_type === 'text') {
    if (!body.content.trim() || body.content.length > allowed.characters) {
      throw new AppError('VALIDATION_ERROR', `Write up to ${allowed.characters} characters.`, {
        details: [{ field: 'content', issue: 'length' }],
      });
    }
    return;
  }
  if (body.size_bytes > allowed.bytes) throw new AppError('FILE_TOO_LARGE', 'That recording is too large.');
  if (body.duration_ms > allowed.seconds * 1000) {
    throw new AppError('VALIDATION_ERROR', 'That recording is longer than this debate allows.', {
      details: [{ field: 'duration_ms', issue: 'maximum' }],
    });
  }
}
