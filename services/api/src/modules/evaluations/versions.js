import { inTransaction } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';

const PARTS = /^r(\d+)\.j(\d+)\.w(\d+)\.s(\d+)\.(.+)$/;
const invalid = (issue, message) =>
  new AppError('VALIDATION_ERROR', message, { details: [{ field: 'version', issue }] });

/**
 * PRD 26 "Evaluator" and TRUST-03. A version names everything that can move a score. One of them is active. The server
 * can only judge with the prompts and the model it was started with, so of the older versions it can go back to those
 * that differ in the writer's prompt. For the others somebody has to change the configuration first, and it says so.
 * @param {{db: any, evaluations: ReturnType<typeof import('./repository.js').createEvaluationRepository>, audit: any, product: any}} dependencies
 */
export function createEvaluatorVersions({ db, evaluations, audit, product }) {
  const { rubrics, providers, limits } = product;
  const { judge_prompt: judge, writer_prompt: writer, writer_prompts: writers, scoring } = rubrics.evaluator;
  const { model, provider } = providers.slots.judge;
  const nameWith = (prompt) => `r${rubrics.version}.j${judge}.w${prompt}.s${scoring}.${model}`;
  /** The writer's prompt of a version this server can run, or null. @param {string} id */
  const promptOf = (id) => {
    const prompt = Number(PARTS.exec(id)?.[3]);
    return writers.includes(prompt) && nameWith(prompt) === id ? prompt : null;
  };

  async function running() {
    const active = await evaluations.activeVersion();
    const prompt = active && promptOf(active._id);
    return { id: nameWith(prompt ?? writer), prompt: prompt ?? writer, isActive: Boolean(prompt) };
  }
  const present = (row, now) => ({
    id: row._id,
    status: row.status,
    provider: row.provider,
    model: row.model,
    noise_band: row.noise_band,
    in_use: row._id === now.id,
    can_run: promptOf(row._id) !== null,
    activated_at: row.activated_at?.toISOString() ?? null,
    created_at: row.created_at.toISOString(),
    calibration: row.calibration_report && {
      dataset: row.calibration_report.dataset,
      items: row.calibration_report.items,
      runs_per_item: row.calibration_report.runs_per_item,
      gates: Object.entries(row.calibration_report.gates).map(([key, { value, limit, passed }]) => ({
        key,
        value,
        limit,
        passed,
      })),
    },
  });
  const failedGates = ({ calibration_report: report }) =>
    Object.values(report?.gates ?? {}).some(({ passed }) => passed !== true);

  async function list() {
    const [rows, now] = await Promise.all([evaluations.versions(), running()]);
    return { in_use: now.id, in_use_is_active: now.isActive, versions: rows.map((row) => present(row, now)) };
  }

  return {
    running,
    list,
    /** How far the last calibration of the version in use moved from the one before, in points. */
    async meanShift() {
      const row = await evaluations.version((await running()).id);
      return row?.calibration_report?.mean_shift ?? null;
    },
    /** The version of this server exists from the start, not only after its first report. */
    remember: () =>
      evaluations.rememberVersion({
        _id: nameWith(writer),
        rubric_version: rubrics.version,
        rubric_hash: evaluations.hashOf(rubrics.modes),
        provider,
        model,
        noise_band: limits.scoring.noise_band_min_points,
      }),
    /**
     * Activate, or go back. A version that was active before was checked then.
     * @param {any} actor @param {{version: string, reason: string}} body @param {string} requestId
     */
    async activate(actor, { version: id, reason }, requestId) {
      await inTransaction(db, async (session) => {
        const [row, before] = await Promise.all([evaluations.version(id), evaluations.activeVersion()]);
        if (!row) throw new AppError('NOT_FOUND', "We couldn't find that version.");
        if (before?._id === id) return;
        if (promptOf(id) === null)
          throw invalid('cannot_run', 'This server cannot run that version. Change its configuration first.');
        if (!row.activated_at && !row.calibration_report)
          throw invalid('not_calibrated', 'This version was never calibrated.');
        if (!row.activated_at && failedGates(row))
          throw invalid('gates_open', 'This version has not passed every calibration gate.');
        await evaluations.activate(id, new Date(), session);
        await audit.add(
          {
            actor_id: actor._id,
            action: row.activated_at ? 'evaluator.roll_back' : 'evaluator.activate',
            target_type: 'evaluator_version',
            target_id: id,
            before: { active: before?._id ?? null },
            after: { active: id, reason },
            request_id: requestId,
          },
          session,
        );
      });
      return list();
    },
  };
}
