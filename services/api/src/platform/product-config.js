import { readFileSync } from 'node:fs';
import { ConfigError } from './config.js';
import { checkContract } from './contracts.js';
import { PRODUCT_CONFIG_DIR } from './paths.js';

const FILES = [
  'limits',
  'queues',
  'quotas',
  'budgets',
  'rubrics',
  'providers',
  'prices',
  'personalities',
  'voices',
  'group',
  'alerts',
];
const WEIGHT_TOTAL = 100;

const deepFreeze = (value) => {
  if (value && typeof value === 'object') Object.values(value).forEach(deepFreeze);
  return Object.freeze(value);
};

/**
 * List what is wrong with a rubric set beyond its shape: weights that do not total 100, or repeated criteria.
 * @param {{evaluator: {writer_prompt: number, writer_prompts: number[]}, modes: Record<string, {key: string, weight: number}[]>}} rubrics
 * @returns {string[]}
 */
export function rubricProblems(rubrics) {
  const { writer_prompt: writer, writer_prompts: writers } = rubrics.evaluator;
  const unknown = writers.includes(writer) ? [] : ['config/rubrics.json: writer_prompt is not one of writer_prompts'];
  const modes = Object.entries(rubrics.modes).flatMap(([mode, criteria]) => {
    const total = criteria.reduce((sum, criterion) => sum + criterion.weight, 0);
    const problems = [];
    if (total !== WEIGHT_TOTAL)
      problems.push(`config/rubrics.json: ${mode} weights total ${total}, expected ${WEIGHT_TOTAL}`);
    if (new Set(criteria.map(({ key }) => key)).size !== criteria.length) {
      problems.push(`config/rubrics.json: ${mode} repeats a criterion`);
    }
    return problems;
  });
  return [...unknown, ...modes];
}

/** Add modes that are open on this computer only. @param {any} product @param {readonly string[]} modes */
export const withOpenModes = (product, modes) => {
  const { lifecycle } = product.limits;
  const available = [...new Set([...lifecycle.available_modes, ...modes])];
  return { ...product, limits: { ...product.limits, lifecycle: { ...lifecycle, available_modes: available } } };
};

/**
 * Load every product configuration file, or refuse to start (PRD 58.3).
 * @param {URL} [directory]
 */
export function loadProductConfig(directory = PRODUCT_CONFIG_DIR) {
  const problems = [];
  const result = {};
  for (const name of FILES) {
    try {
      result[name] = JSON.parse(readFileSync(new URL(`${name}.json`, directory), 'utf8'));
    } catch (error) {
      problems.push(`config/${name}.json cannot be read: ${error.code ?? error.name}`);
      continue;
    }
    const { valid, issues } = checkContract(`config/${name}`, result[name]);
    if (!valid)
      problems.push(...issues.map(({ field, issue }) => `config/${name}.json: ${field || '(root)'} ${issue}`));
    else if (name === 'rubrics') problems.push(...rubricProblems(result[name]));
    else if (name === 'budgets' && result[name].paid_providers && result[name].global_daily_cap_inr === null) {
      problems.push('config/budgets.json: global_daily_cap_inr must be set when paid_providers is true');
    }
  }
  if (problems.length > 0) throw new ConfigError(problems);
  return deepFreeze(result);
}
