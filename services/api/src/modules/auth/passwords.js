import { readFileSync } from 'node:fs';
import argon2 from 'argon2';
import { AppError } from '../../platform/errors.js';

// OWASP's recommendation for Argon2id is at least 19 MiB with 2 passes. This is above it and takes well under 100 ms.
const OPTIONS = Object.freeze({ type: argon2.argon2id, memoryCost: 32_768, timeCost: 3, parallelism: 1 });
const MIN_DISTINCT = 5;
const common = new Set(readFileSync(new URL('./common-passwords.txt', import.meta.url), 'utf8').split(/\r?\n/));
common.delete('');

/** Letters people swap for look-alikes, so "P@ssw0rd" counts as "password". */
const SWAPS = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i' };
const plain = (text) => text.toLowerCase().normalize('NFKC');
const unswapped = (text) => text.replace(/[013457@$!]/g, (character) => SWAPS[character]);
const isRun = (text) => {
  const steps = new Set(Array.from(text).map((c, i, all) => (i ? c.codePointAt(0) - all[i - 1].codePointAt(0) : 1)));
  return steps.size === 1;
};

/**
 * AUTH-07: guessable passwords are refused, and no symbols are demanded.
 * @param {string} password
 * @param {string[]} [personal] Things others know about this person, such as their email.
 */
export function assertGoodPassword(password, personal = []) {
  const typed = plain(password);
  // "P@ssword2024" is a common word with a year behind it.
  const stem = (text) => text.replace(/[\d\W_]+$/u, '');
  const readings = [typed, stem(typed), unswapped(typed), unswapped(stem(typed))];
  // "monkeymonkey" is one common word.
  const candidates = [...readings, ...readings.map((text) => text.replace(/^(.{3,}?)\1+$/u, '$1'))];
  const known = personal.flatMap((item) => [plain(item), plain(item).split('@')[0]]).filter((item) => item.length > 3);
  const weak =
    candidates.some((item) => common.has(item)) ||
    known.some((item) => candidates.includes(item)) ||
    new Set(typed).size < MIN_DISTINCT ||
    isRun(typed);
  if (weak) {
    throw new AppError('VALIDATION_ERROR', 'That password is easy to guess. Try a few words you will remember.', {
      details: [{ field: 'password', issue: 'too_common' }],
    });
  }
}

/** @param {string} password */
export const hashPassword = (password) => argon2.hash(password, OPTIONS);

let placeholder;
/** Takes the same time when there is no account or no password, so timing says nothing. @param {string | null | undefined} hash @param {string} password */
export async function checkPassword(hash, password) {
  placeholder ??= hashPassword('no account has this password');
  const matches = await argon2.verify(hash ?? (await placeholder), password);
  return Boolean(hash) && matches;
}
