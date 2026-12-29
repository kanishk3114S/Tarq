import { evaluationInput } from './input.js';

const PATH = '/internal/v1/fairness';
const LONGEST_MS = 90_000;
const MOST = 5;
/** What somebody claimed. An example or an answer to somebody else is not a point the other side has to meet. */
const OWN_POINTS = new Set(['position', 'claim', 'reason', 'conclusion', 'rebuttal']);

/** The arguments somebody made themselves, the main and strongest first. @param {any} result */
export function pointsOf(result) {
  const units = (result.argument_units ?? [])
    .filter(({ type }) => OWN_POINTS.has(type))
    .sort((a, b) => Number(b.role === 'main') - Number(a.role === 'main') || b.strength - a.strength)
    .map(({ id, quote }) => ({ id, text: quote.text }));
  const { strongest, weakest = [] } = result.report ?? {};
  // Reports from before the argument map kept only these.
  const kept = [strongest, ...weakest].filter(Boolean).map((item) => ({ id: item.unit_id, text: item.quote.text }));
  const seen = new Set();
  return (units.length ? units : kept).filter(({ text }) => !seen.has(text) && seen.add(text)).slice(0, MOST);
}

/**
 * "How fairly did you represent the other side?" (PRD 23.3): asked after the report is there, and never part of a score.
 * @param {any} dependencies
 */
export function createFairness({
  evaluations,
  debates,
  turns,
  transcripts,
  usage,
  outbox,
  ai,
  refOf,
  product,
  logger,
}) {
  const { provider, model } = product.providers.slots.judge;

  /** Null unless both debates are about the same words and take opposite sides. @param {any} debate */
  async function earlierOf(debate) {
    const before = debate.switched_from && (await debates.find(debate.user_id, debate.switched_from));
    if (!before || before.topic.proposition !== debate.topic.proposition) return null;
    if (![before.user_position, debate.user_position].sort().every((side, i) => side === ['against', 'for'][i]))
      return null;
    const row = await evaluations.ofDebate(before._id);
    const points = row?.status === 'ready' ? pointsOf(row.result) : [];
    return points.length ? { debate_id: before._id, points } : null;
  }
  const settle = (id, debateId, status, points = []) =>
    evaluations.update(id, 'ready', { $set: { fairness: { status, debate_id: debateId, points } } });

  async function ask(row, debate, earlier, requestId, signal) {
    const [rows, heard] = await Promise.all([turns.spoken(debate._id), transcripts.ofDebate(debate._id)]);
    const { body } = evaluationInput(debate, rows, heard, true);
    const key = `${row._id}:fairness`;
    const event = { user_ref: refOf(row.user_id), debate_id: debate._id, service: 'llm', purpose: 'evaluation' };
    await usage.start({ key, ...event });
    try {
      const { points, usage: used } = await ai.ask({
        path: PATH,
        contract: 'fairness-result',
        requestId,
        signal,
        firstByteMs: LONGEST_MS,
        body: {
          schema_version: 1,
          language: debate.language,
          proposition: debate.topic.proposition,
          position: debate.user_position,
          earlier: earlier.points,
          turns: body.turns.filter(({ participant }) => participant === 'user'),
        },
      });
      const { input_tokens, output_tokens, llm_calls: calls, cost_usd, latency_ms } = used;
      const units = { input_tokens, output_tokens };
      await usage.succeed(key, { provider, model, units, calls, cost_usd, latency_ms });
      return points;
    } catch (error) {
      await usage.fail(key);
      throw error;
    }
  }

  return {
    earlierOf,
    /** @param {any} row @param {string} requestId @param {import('mongoose').ClientSession} session */
    enqueue: (row, requestId, session) =>
      outbox.add(
        {
          queue: 'evaluation',
          name: 'fairness',
          job_id: `fair.${row._id}`,
          payload: { request_id: requestId, resource_id: row._id },
        },
        session,
      ),
    /** @param {{id: string, requestId: string, signal: AbortSignal}} job */
    async run({ id, requestId, signal }) {
      const row = await evaluations.get(id);
      if (row?.fairness?.status !== 'running') return;
      const debate = await debates.get(row.debate_id);
      const earlier = debate && (await earlierOf(debate));
      if (!earlier) {
        await settle(id, row.fairness.debate_id, 'unavailable');
        return;
      }
      const words = new Map(earlier.points.map((point) => [point.id, point.text]));
      const points = (await ask(row, debate, earlier, requestId, signal)).map(({ id: unit, ...point }) => ({
        text: words.get(unit),
        ...point,
      }));
      await settle(id, earlier.debate_id, points.length ? 'ready' : 'unavailable', points);
      logger.info({ event: 'fairness.saved', debate_id: row.debate_id, request_id: requestId, count: points.length });
    },
    /** The report is complete without it. @param {string} id */
    async fail(id) {
      const row = await evaluations.get(id);
      if (row?.fairness?.status === 'running') await settle(id, row.fairness.debate_id, 'unavailable');
    },
  };
}
