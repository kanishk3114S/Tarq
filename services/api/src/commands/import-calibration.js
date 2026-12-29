/**
 * Puts the result of a calibration run beside the version it measured, so that the version can be activated (TRUST-01).
 * Usage: npm run calibration:import -- services/ai/eval-output/calibration.json
 */
import { readFileSync } from 'node:fs';
import { createEvaluationRepository } from '../modules/evaluations/repository.js';
import { loadConfig } from '../platform/config.js';
import { connectDatabase } from '../platform/db.js';
import { loadProductConfig } from '../platform/product-config.js';

/** @param {import('mongoose').Connection} db @param {any} report @param {any} product @returns {Promise<string>} The version. */
export async function importCalibration(db, report, { rubrics, limits, providers }) {
  const { evaluator_version: id, gates, stand_in: isStandIn } = report ?? {};
  if (typeof id !== 'string' || !gates) throw new Error('This file is not the result of a calibration run.');
  if (isStandIn) throw new Error('This run was made with the stand-in model and says nothing about a real one.');
  const evaluations = createEvaluationRepository(db);
  const least = limits.scoring.noise_band_min_points;
  await evaluations.rememberVersion({
    _id: id,
    rubric_version: Number(/^r(\d+)/.exec(id)[1]),
    rubric_hash: evaluations.hashOf(rubrics.modes),
    provider: providers.slots.judge.provider,
    model: id.split('.').slice(4).join('.'),
    noise_band: least,
  });
  // PRD 47.4: the same speeches, judged again, should get the same scores. Only runs over the same set compare.
  const before = (await evaluations.version(id)).calibration_report;
  const isSameSet = before?.dataset === report.dataset && before?.items === report.items;
  const comparable = isSameSet && typeof before.mean_score === 'number' && typeof report.mean_score === 'number';
  const shift = comparable ? Math.round(Math.abs(report.mean_score - before.mean_score) * 100) / 100 : null;
  await evaluations.calibrated(id, { ...report, mean_shift: shift }, Math.max(least, report.noise_band ?? 0));
  return id;
}

if (process.argv[1]?.endsWith('import-calibration.js')) {
  const [file] = process.argv.slice(2);
  if (!file) {
    process.stderr.write('Usage: npm run calibration:import -- <calibration.json>\n');
    process.exit(1);
  }
  const config = loadConfig(process.env);
  const db = await connectDatabase(config.mongodbUri);
  try {
    const id = await importCalibration(db, JSON.parse(readFileSync(file, 'utf8')), loadProductConfig());
    process.stdout.write(`Saved with version ${id}. Activate it on the admin page.\n`);
  } finally {
    await db.close();
  }
}
