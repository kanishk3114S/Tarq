import { inTransaction, isDuplicate } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { sha256 } from '../../platform/crypto.js';
import { scoreProblems, skillScores } from './arithmetic.js';
import { discussionOf } from './discussion.js';
import { evaluationInput } from './input.js';
import { presentEvaluation, retriesLeft } from './present.js';

const PATH = '/internal/v1/evaluate';
const MINUTE_MS = 60_000;
const BATCH = 50;
const FROM = ['active', 'paused', 'abandoned'];
const END_REASON = { too_short: 'too_short', too_few_turns: 'too_few_turns' };
const failed = (cause) =>
  new AppError('EVALUATION_FAILED', 'The report could not be made.', { retryable: true, cause });

/**
 * From "I am done" to a report (PRD 9 to 12, 43.1). Node owns the state and checks every number again (D-05).
 * @param {any} dependencies
 */
export function createEvaluations({
  db,
  evaluations,
  debates,
  turns,
  transcripts,
  recordings,
  notifications,
  usage,
  lifecycle,
  idempotency,
  outbox,
  ai,
  events,
  own,
  refOf,
  product,
  logger,
}) {
  const { limits, rubrics, providers } = product;
  const rules = limits.evaluation;
  const judge = providers.slots.judge;
  /** Only for finding the same work again. The evaluator's own, longer name replaces it with the result. */
  const expected = `r${rubrics.version}.${judge.model}`;
  const jobId = ({ debate_id: id, attempt }) => `eval.${id}.${attempt}.${expected.replace(/[^\w-]/g, '-')}`;
  const publish = (row, key, event, data) =>
    events.publishOnce(row.debate_id, `${row._id}:${row.attempt}:${key}`, event, data);

  const enqueue = (row, requestId, session) =>
    outbox.add(
      {
        queue: 'evaluation',
        name: 'evaluate',
        job_id: jobId(row),
        payload: { request_id: requestId, resource_id: row._id },
      },
      session,
    );
  /** The worker relays too, so a failure here only means a slower start. */
  const hurry = (requestId) =>
    outbox.relay().catch((error) => logger.warn({ event: 'outbox.relay_failed', request_id: requestId, err: error }));

  async function said(debate, session) {
    const [rows, heard] = await Promise.all([turns.spoken(debate._id, session), transcripts.ofDebate(debate._id)]);
    const ids = new Set(rows.map(({ _id: id }) => id));
    return { rows, heard: heard.filter(({ turn_id: id }) => ids.has(id)) };
  }

  /** In the transaction that ends the debate, so there is no state without its job (JOB-06). */
  async function begin(debate, { checked, requestId, actor }, session) {
    const { rows, heard } = await said(debate, session);
    const { labels, hash } = evaluationInput(debate, rows, heard, checked);
    const row = await evaluations.create(
      {
        debate_id: debate._id,
        user_id: debate.user_id,
        mode: debate.mode,
        evaluator_version: expected,
        input_hash: hash,
        transcript_checked: checked,
        turns: labels,
      },
      session,
    );
    await enqueue(row, requestId, session);
    await lifecycle.transition(
      debate,
      { to: 'evaluating', actor, reason: 'report_requested', requestId, changes: { evaluation_id: row._id } },
      session,
    );
    return row;
  }

  async function bandOf(row) {
    const known = await evaluations.version(row.evaluator_version);
    return Math.max(limits.scoring.noise_band_min_points, known?.noise_band ?? 0);
  }
  async function previousOf(debate) {
    if (debate.attempt_number < 2) return null;
    const earlier = (await debates.attemptsOf(debate.user_id, debate.attempt_group_id))
      .filter((item) => item.attempt_number < debate.attempt_number)
      .sort((a, b) => b.attempt_number - a.attempt_number);
    const ready = await evaluations.readyOf(earlier.map(({ _id: id }) => id));
    const found = earlier.find(({ _id: id }) => ready.some((row) => row.debate_id === id));
    return found ? { debate: found, evaluation: ready.find((row) => row.debate_id === found._id) } : null;
  }
  async function present(debate, row) {
    const [band, previous] = await Promise.all([bandOf(row), previousOf(debate)]);
    const isOver = ['ready', 'not_scored'].includes(row.status);
    const discussion = debate.mode === 'group' && isOver ? discussionOf(await turns.spoken(debate._id)) : null;
    return presentEvaluation(row, { band, previous, debate, discussion, perDay: rules.retries_per_day });
  }
  async function existing(userId, id) {
    const debate = await own(userId, id);
    const row = await evaluations.ofDebate(id);
    if (!row) throw new AppError('NOT_FOUND', 'There is no report for this debate yet.');
    return { debate, row };
  }

  async function again(debate, row, { actor, requestId, changes }) {
    return inTransaction(db, async (session) => {
      const update = {
        $set: { status: 'running', stage: 'reading', next_retry_at: null, failure: null, ...changes.$set },
        $inc: { attempt: 1, ...changes.$inc },
        ...(changes.$push ? { $push: changes.$push } : {}),
      };
      const next = await evaluations.update(row._id, 'failed', update, session);
      if (!next) throw lifecycle.conflict();
      await lifecycle.transition(debate, { to: 'evaluating', actor, reason: 'report_retried', requestId }, session);
      await enqueue(next, requestId, session);
      return next;
    });
  }

  /** Everything a finished evaluation changes, or nothing (DATA-03). */
  async function finish(row, result, requestId) {
    const status = result.status === 'scored' ? 'ready' : 'not_scored';
    const now = new Date();
    const debate = await debates.get(row.debate_id);
    if (!debate) return;
    await evaluations.rememberVersion({
      _id: result.evaluator_version,
      rubric_version: rubrics.version,
      rubric_hash: sha256(JSON.stringify(rubrics.modes)),
      provider: judge.provider,
      model: judge.model,
      noise_band: limits.scoring.noise_band_min_points,
    });
    await inTransaction(db, async (session) => {
      const saved = await evaluations.update(
        row._id,
        'running',
        { $set: { status, stage: null, result, evaluator_version: result.evaluator_version, completed_at: now } },
        session,
      );
      if (!saved) return;
      const scored = status === 'ready';
      if (scored) {
        const shared = {
          user_id: row.user_id,
          debate_id: row.debate_id,
          evaluation_id: row._id,
          mode: row.mode,
          eligible: result.counts_in_trends,
          evaluator_version: result.evaluator_version,
          scored_at: now,
        };
        const rows = skillScores(result.criteria).map((item) => ({ ...shared, ...item }));
        if (rows.length) await evaluations.addSkills(rows, session);
      }
      await lifecycle.transition(
        debate,
        {
          to: 'completed',
          actor: 'system',
          reason: scored ? 'report_ready' : 'no_score',
          requestId,
          changes: {
            end_reason: scored ? 'user_ended' : (END_REASON[result.reason] ?? result.reason),
            score_summary: scored ? { total: result.overall, label: result.level_name } : null,
            counts_in_trends: result.counts_in_trends,
            evaluator_version: result.evaluator_version,
          },
        },
        session,
      );
      const type = scored ? 'report_ready' : 'report_not_scored';
      const title = debate.topic.title;
      await notifications.add({ user_id: row.user_id, type, debate_id: row.debate_id, title }, session);
    });
  }

  /** Bring live events level with the saved record. Safe to repeat. */
  async function announce(id) {
    const row = await evaluations.get(id);
    if (!row || row.status === 'running') return;
    const status = row.status === 'failed' ? 'evaluation_failed' : 'completed';
    await publish(row, 'status', 'debate.status', { status, reason: row.failure ?? row.result?.reason ?? null });
    if (row.status !== 'failed') await publish(row, 'ready', 'evaluation.ready', { evaluation_id: id });
  }

  async function ask(row, requestId, signal) {
    const debate = await debates.get(row.debate_id);
    const { rows, heard } = await said(debate);
    const { body } = evaluationInput(debate, rows, heard, row.transcript_checked);
    const key = `${row._id}:${row.attempt}`;
    const event = { user_ref: refOf(row.user_id), debate_id: row.debate_id, service: 'llm', purpose: 'evaluation' };
    await usage.start({ key, ...event });
    try {
      for await (const line of ai.stream({ path: PATH, contract: 'ndjson-evaluate', requestId, signal, body })) {
        if (line.type === 'error') throw failed(new Error(line.code));
        if (line.type === 'stage') {
          await evaluations.update(row._id, 'running', { $set: { stage: line.stage } });
          await publish(row, `stage:${line.stage}`, 'evaluation.stage', { stage: line.stage });
          continue;
        }
        const { result } = line;
        const { input_tokens, output_tokens, llm_calls: calls, cost_usd, latency_ms } = result.usage;
        await usage.succeed(key, { ...judgeUsed, units: { input_tokens, output_tokens }, calls, cost_usd, latency_ms });
        return result;
      }
      throw failed(new Error('The evaluator stopped without a result'));
    } catch (error) {
      await usage.fail(key);
      throw error;
    }
  }
  const judgeUsed = { provider: judge.provider, model: judge.model };

  return {
    begin,
    hurry,
    /** @param {any} userId @param {string} id @param {{transcript_checked: boolean}} body @param {unknown} key @param {string} requestId */
    async request(userId, id, body, key, requestId) {
      const first = await own(userId, id);
      try {
        await idempotency.once({
          scope: `${userId}:evaluation`,
          key,
          body: { ...body, debate_id: id },
          resourceId: id,
          create: async (session) => {
            let debate = await own(userId, id);
            if (!FROM.includes(debate.status)) throw lifecycle.conflict();
            if (await turns.busy(id)) {
              throw new AppError('TURN_IN_PROGRESS', 'Your last words are still being read. Give it a moment.', {
                retryable: true,
              });
            }
            const { rows, heard } = await said(debate, session);
            if (!rows.some(({ participant }) => participant === 'user')) {
              throw new AppError('TOO_SHORT_TO_EVALUATE', 'There is nothing to judge yet.');
            }
            const unsure = heard.some(({ confidence: c }) => c !== null && c < rules.stt_confidence_min);
            if (debate.mode === 'solo' && unsure && !body.transcript_checked) {
              throw new AppError('VALIDATION_ERROR', 'Check the transcript first. Parts of it were hard to hear.', {
                details: [{ field: 'transcript_checked', issue: 'needed' }],
              });
            }
            if (debate.status !== 'abandoned') {
              const move = { to: 'ending', actor: 'user', reason: 'user_ended', requestId };
              debate = await lifecycle.transition(debate, move, session);
            }
            await begin(debate, { checked: body.transcript_checked, requestId, actor: 'user' }, session);
          },
        });
      } catch (error) {
        // The same words for the same evaluator: that report exists already.
        if (!isDuplicate(error, 'same_input')) throw error;
      }
      hurry(requestId);
      // STORE-03: from here on the words are confirmed and the sound has done its work.
      await recordings.confirmed(first);
      const { debate, row } = await existing(userId, id);
      return present(debate, row);
    },
    /** @param {any} userId @param {string} id */
    async get(userId, id) {
      const { debate, row } = await existing(userId, id);
      return present(debate, row);
    },
    /** @param {any} userId @param {string} id @param {string} requestId */
    async retry(userId, id, requestId) {
      const { debate, row } = await existing(userId, id);
      if (row.status !== 'failed') throw lifecycle.conflict();
      if (!retriesLeft(row, rules.retries_per_day)) {
        throw new AppError('QUOTA_EXCEEDED', 'You have tried this three times today. We keep trying for you.');
      }
      const changes = { $push: { manual_retries: new Date() } };
      const next = await again(debate, row, { actor: 'user', requestId, changes });
      hurry(requestId);
      return present(await own(userId, id), next);
    },
    /** REP-04. @param {any} userId @param {string} id @param {{fair: boolean, reason?: string, share?: boolean}} body */
    async feedback(userId, id, { fair, reason, share = false }) {
      const { debate, row } = await existing(userId, id);
      if (row.status !== 'ready') throw lifecycle.conflict();
      const feedback = { fair, reason: reason?.trim() || null, shared: share, at: new Date() };
      return present(debate, await evaluations.feedback(row._id, feedback, !fair));
    },

    /** One job (JOB-03): check, work, save, announce. @param {{id: string, requestId: string, signal: AbortSignal}} job */
    async run({ id, requestId, signal }) {
      const row = await evaluations.get(id);
      if (!row) return;
      if (row.status !== 'running') {
        await announce(id);
        return;
      }
      // Saved before anything else happens to it, so a crash after this line pays for nothing twice (JOB-04).
      const result = row.result ?? (await ask(row, requestId, signal));
      if (result.status === 'failed') throw failed(new Error(result.reason));
      const problems = scoreProblems(result, rubrics.modes[row.mode]);
      if (problems.length) throw failed(new Error(`The numbers do not add up: ${problems.join('; ')}`));
      if (!row.result) await evaluations.update(id, 'running', { $set: { result } });
      await finish(row, result, requestId);
      await announce(id);
      logger.info({
        event: 'evaluation.saved',
        debate_id: row.debate_id,
        request_id: requestId,
        outcome: result.status,
        reason: result.reason,
      });
    },
    /** No attempts are left (PRD 39). The words are safe, and two more tries come by themselves. @param {string} id @param {string} requestId */
    async fail(id, requestId) {
      const row = await evaluations.get(id);
      const debate = row && (await debates.get(row.debate_id));
      if (!debate || row.status !== 'running') return;
      const wait = rules.auto_retry_minutes[row.automatic_retries];
      const next = wait === undefined ? null : new Date(Date.now() + wait * MINUTE_MS);
      await inTransaction(db, async (session) => {
        const update = { $set: { status: 'failed', stage: null, failure: 'EVALUATION_FAILED', next_retry_at: next } };
        if (!(await evaluations.update(id, 'running', update, session))) return;
        const move = { to: 'evaluation_failed', actor: 'system', reason: 'report_failed', requestId };
        await lifecycle.transition(debate, move, session);
      });
      await announce(id);
    },
    /** @param {string} requestId */
    async sweep(requestId) {
      const rows = await evaluations.due(new Date(), BATCH);
      for (const row of rows) {
        const debate = await debates.get(row.debate_id);
        if (!debate || debate.status !== 'evaluation_failed') continue;
        await again(debate, row, { actor: 'system', requestId, changes: { $inc: { automatic_retries: 1 } } });
      }
      return rows.length;
    },
    /** For the snapshot of a room. @param {string} debateId */
    async state(debateId) {
      const row = await evaluations.ofDebate(debateId);
      if (!row) return null;
      const stage = row.status === 'running' ? (row.stage ?? 'reading') : null;
      const reason = row.status === 'failed' ? 'provider_failed' : (row.result?.reason ?? null);
      return { id: row._id, status: row.status, stage, reason };
    },
  };
}
