/**
 * Names for scores (SCORE-02, SCORE-03). Real scores always come from the api: this only draws and labels them,
 * and lets tests prove that the Example on the landing page follows the published formula.
 */
export const MAX_SCORE = 96;
/** The top of each overall level. */
export const LEVEL_TOPS = [20, 40, 60, 80, 96];
const OFFSETS = { low: 4, mid: 10, high: 16 };

/** @param {number} level @param {'low' | 'mid' | 'high'} [placement] */
export const scoreFor = (level, placement = 'mid') => (level === 0 ? 0 : (level - 1) * 20 + OFFSETS[placement]);

/** Index into the five level names. @param {number} score */
export const levelIndex = (score) => LEVEL_TOPS.findIndex((top) => score <= top);
