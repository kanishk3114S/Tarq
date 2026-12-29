import rubrics from '../../../../../config/rubrics.json';

/** The names of the seven skills, as SOLO names them. @type {Record<string, string>} */
export const SKILL_NAMES = Object.fromEntries(
  rubrics.modes.solo.filter(({ skill }) => skill).map(({ skill, name }) => [skill, name]),
);
