import { randomInt } from 'node:crypto';

/** Names that could pass for us, for a page, or for a role (PROF-01). */
const RESERVED = new Set(
  `about account admin administrator api app auth billing blog bot contact dashboard debate debates delete demo deleted
  duo everyone example feedback group help helpdesk history home index info legal login logout mail me mod moderator
  news no_reply noreply notifications null official onboarding owner password payment policy postmaster press privacy
  profile progress public register report reports root sales security settings shop signin signup solo staff status
  support sysadmin system tarq tarq_admin tarq_support tarq_team team terms test topic topics undefined user users
  verify webmaster www you`.split(/\s+/),
);
// No vowels, so no words, and nothing that looks like something else.
const LETTERS = 'bcdfghjkmnpqrstvwxz23456789';
const LENGTH = 7;

/** @param {string} username Already lowercase. */
export const isReserved = (username) => RESERVED.has(username) || username.startsWith('tarq_');

/** A neutral first username. It says nothing about the person. */
export const randomUsername = () =>
  `speaker_${Array.from({ length: LENGTH }, () => LETTERS[randomInt(LETTERS.length)]).join('')}`;
