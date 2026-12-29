const LANDED_BY = 1;

/** PRD 23.2: at least one level better. @param {any} row */
export const hasLanded = (row) => row.state === 'done' && row.level_after >= row.level_before + LANDED_BY;

/** @param {any} row */
export const presentRepair = (row) => ({
  id: row._id,
  argument_unit_id: row.argument_unit_id,
  attempt: row.attempt,
  input_type: row.input_type,
  state: row.state,
  text: row.text,
  level_before: row.state === 'done' ? row.level_before : null,
  level_after: row.level_after,
  landed: hasLanded(row),
  comment: row.comment,
  reason: row.reason,
  error_code: row.error_code,
  retryable: row.retryable,
  created_at: row.created_at.toISOString(),
});

/**
 * The arguments of one report and every try at them. The suggestion waits until the person has tried (REPAIR-01).
 * @param {{evaluation: any, rows: any[], leftToday: number, perArgument: number}} found
 */
export function presentRepairs({ evaluation, rows, leftToday, perArgument }) {
  const names = new Map(evaluation.result.criteria.map(({ key, name }) => [key, name]));
  return {
    debate_id: evaluation.debate_id,
    left_today: leftToday,
    arguments: evaluation.result.report.weakest.map((weak) => {
      const tries = rows.filter(({ argument_unit_id: unit }) => unit === weak.unit_id);
      const done = tries.filter(({ state }) => state === 'done').length;
      const { unit_id, quote, criterion, weakness_type, weakness, why_it_matters, stronger_version } = weak;
      return {
        unit_id,
        quote,
        criterion,
        criterion_name: names.get(criterion) ?? criterion,
        weakness_type,
        weakness,
        why_it_matters,
        stronger_version: done ? stronger_version : null,
        left: Math.max(0, perArgument - done),
        attempts: tries.map(presentRepair),
      };
    }),
  };
}
