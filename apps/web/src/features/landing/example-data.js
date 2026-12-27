/**
 * The numbers behind everything labelled "Example" on the landing page. They are hand made. The report follows the
 * worked example in PRD appendix A.2, and a test recomputes its score from the published weights.
 */
export const EXAMPLE_LEVELS = {
  logic: [3, 'mid'],
  critical_thinking: [2, 'high'],
  clarity: [4, 'low'],
  evidence: [2, 'high'],
  counterargument: [1, 'mid'],
  coherence: [3, 'high'],
  relevance: [4, 'high'],
  conclusion: [2, 'mid'],
};
export const EXAMPLE_SCORE = 43;

/** Which transcript lines the notes point at. */
export const STRONG_SEGMENT = 1;
export const WEAK_SEGMENTS = [3, 4, 6];

export const EXAMPLE_SKILLS = [
  { key: 'relevance', value: 72 },
  { key: 'clarity', value: 66 },
  { key: 'logic', value: 58 },
  { key: 'evidence', value: 49 },
  { key: 'critical_thinking', value: 44 },
  { key: 'counterargument', value: 38 },
  { key: 'coherence', value: null, debatesNeeded: 2 },
];

export const NOISE_BAND = 4;
export const EXAMPLE_TREND = [30, 28, 34, 33, 40, 38, 43, 41, 47, 50].map((value, index) => ({
  label: String(index + 1),
  value,
  version: index < 6 ? '1.0' : '1.1',
}));
