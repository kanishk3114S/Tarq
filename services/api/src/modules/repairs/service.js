import { inTransaction, isDuplicate } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { newResourceId } from '../../platform/ids.js';
import { wordsOf } from '../../platform/words.js';
import { timeFactor } from '../turns/rules.js';
import { presentRepair, presentRepairs } from './present.js';

const ID = /^rep_[0-9a-f]{32}$/;
const MB = 1024 * 1024;
const SLACK_SECONDS = 5;
const HOUR_MS = 3_600_000;
const LEAST_WORDS = 5;
const MAX_RUNS = 4;
const JUDGE_MS = 45_000;
const STUCK_MS = 10 * 60_000;
const BATCH = 100;
const busy = () => new AppError('TURN_IN_PROGRESS', 'Your last try is still being read.', { retryable: true });
const tooShort = () => new AppError('TOO_SHORT_TO_EVALUATE', `Say at least ${LEAST_WORDS} words.`);

/**
 * The Repair Round (PRD 23.2): one weak argument again, judged on the one thing that was weak. The report and its score
 * are only read here, never written (REPAIR-03).
 * @param {any} dependencies
 */
export function createRepairs({
  db,
  repairs,
  evaluations,
  debates,
  recordings,
  recognise,
  statistics,
  practice,
  quotas,
  usage,
  idempotency,
  outbox,
  ai,
  own,
  refOf,
  spend,
  product,
  hurry,
  logger,
}) {
  const { limits, providers } = product;
  const rules = limits.repairs;
  const { provider, model } = providers.slots.judge;
  const allowedFor = ({ time_factor: factor = 1 }) => ({
    seconds: rules.seconds * factor + SLACK_SECONDS,
    bytes: rules.upload_mb * MB,
  });

  async function reportOf(userId, debateId) {
    const debate = await own(userId, debateId);
    const evaluation = await evaluations.ofDebate(debateId);
    if (evaluation?.status !== 'ready') throw new AppError('NOT_FOUND', 'There is no report to repair yet.');
    return { debate, evaluation };
  }
  const triesOf = async (userId, evaluation) =>
    (await repairs.ofDebate(userId, evaluation.debate_id)).filter((row) => row.evaluation_id === evaluation._id);
  async function find(userId, debateId, id) {
    const { evaluation } = await reportOf(userId, debateId);
    const row = ID.test(id) ? (await triesOf(userId, evaluation)).find((item) => item._id === id) : null;
    if (!row) throw new AppError('NOT_FOUND', "We couldn't find that try.");
    return row;
  }

  /** Somebody is waiting for it, so it goes with the live turns. */
  const enqueue = (row, requestId, session) =>
    outbox.add(
      {
        queue: 'turn',
        name: 'repair',
        job_id: `repair.${row._id}.${row.run}`,
        payload: { request_id: requestId, resource_id: row._id },
      },
      session,
    );

  /** A try that was never judged is no try: it makes room and gives back what it took. */
  async function makeRoom(tries, session) {
    if (tries.some(({ state }) => ['listening', 'judging'].includes(state))) throw busy();
    for (const row of tries.filter(({ state }) => state !== 'done')) {
      await repairs.remove(row._id, session);
      if (row.state === 'uploading' || row.retryable) {
        await quotas.release(row.user_id, 'repairs', row.quota_day, session);
      }
    }
  }

  /** @param {any} row @param {{code: string, retryable: boolean, reason?: string}} failure */
  async function close(row, { code, retryable, reason = null }) {
    await inTransaction(db, async (session) => {
      const changes = { state: 'failed', error_code: code, retryable, reason };
      const failed = await repairs.advance(row._id, ['listening', 'judging'], changes, session);
      if (failed && !retryable) await quotas.release(row.user_id, 'repairs', row.quota_day, session);
    });
    if (!retryable) await recordings.discardTurn(row._id);
    logger.info({ event: 'repair.failed', repair_id: row._id, code });
  }

  async function listen(row, debate, job) {
    const spoken = { id: row._id, userId: row.user_id, recordingId: row.recording_id, run: row.run };
    const { original_text: text } = await recognise(spoken, debate, allowedFor(row), { ...job, live: true });
    if (wordsOf(text).length < LEAST_WORDS) throw tooShort();
    // Saved before the judge is asked, so a second go starts here (TURN-03).
    const next = await repairs.advance(row._id, ['listening'], { state: 'judging', text: text.slice(0, 6000) });
    await recordings.discardTurn(row._id);
    return next;
  }

  async function ask(row, debate, weak, before, { requestId, signal }) {
    const key = `${row._id}:llm:${row.run}`;
    const event = { user_ref: refOf(row.user_id), debate_id: row.debate_id, service: 'llm', purpose: 'repair' };
    await usage.start({ key, ...event });
    try {
      const result = await ai.ask({
        path: '/internal/v1/repair',
        contract: 'repair-result',
        requestId,
        signal,
        firstByteMs: JUDGE_MS,
        body: {
          schema_version: 1,
          mode: debate.mode,
          language: debate.language,
          proposition: debate.topic.proposition,
          position: debate.user_position,
          criterion: row.criterion,
          quote: weak.quote.text,
          attempt: row.text,
          before_level: before,
        },
      });
      const { input_tokens, output_tokens, llm_calls: calls, cost_usd, latency_ms } = result.usage;
      const units = { input_tokens, output_tokens };
      await usage.succeed(key, { provider, model, units, calls, cost_usd, latency_ms });
      return result;
    } catch (error) {
      await usage.fail(key);
      throw error;
    }
  }

  /** The try, the numbers and what it earned, or nothing (DATA-03). */
  const save = (row, result) =>
    inTransaction(db, async (session) => {
      const { level_before, level_after, comment, evaluator_version } = result;
      const changes = { state: 'done', level_before, level_after, comment, evaluator_version };
      if (!(await repairs.advance(row._id, ['judging'], changes, session))) return;
      const facts = await statistics.refresh(row.user_id, session);
      await practice.award(row.user_id, facts, row.debate_id, session);
    });

  return {
    /** @param {any} userId @param {string} debateId */
    async list(userId, debateId) {
      const { evaluation } = await reportOf(userId, debateId);
      const [rows, today] = await Promise.all([triesOf(userId, evaluation), quotas.today(userId)]);
      return presentRepairs({ evaluation, rows, leftToday: today.repairs.left, perArgument: rules.per_argument });
    },

    /** @param {any} user @param {string} debateId @param {any} body @param {unknown} key @param {string} requestId */
    async create(user, debateId, body, key, requestId) {
      const { debate, evaluation } = await reportOf(user._id, debateId);
      const weak = evaluation.result.report.weakest.find(({ unit_id: unit }) => unit === body.argument_unit_id);
      if (!weak) throw new AppError('NOT_FOUND', 'That is not one of your weakest arguments.');
      await spend.assertRoom();
      const written = body.input_type === 'text';
      if (written && wordsOf(body.content).length < LEAST_WORDS) throw tooShort();
      const id = newResourceId('rep');
      const day = await quotas.prepare(user._id);
      let resourceId;
      try {
        ({ resourceId } = await idempotency.once({
          scope: `${user._id}:repair`,
          key,
          body: { ...body, debate_id: debateId },
          resourceId: id,
          create: async (session) => {
            const tries = (await triesOf(user._id, evaluation)).filter((row) => row.argument_unit_id === weak.unit_id);
            const done = tries.filter(({ state }) => state === 'done').length;
            if (done >= rules.per_argument) {
              throw new AppError('QUOTA_EXCEEDED', `You have tried this argument ${rules.per_argument} times.`);
            }
            await makeRoom(tries, session);
            await quotas.reserve(user._id, 'repairs', { day, session });
            const sound = written
              ? null
              : await recordings.prepare(
                  { debate: { ...debate, keep_audio: false }, turnId: id, sound: body },
                  session,
                );
            const row = await repairs.create(
              {
                _id: id,
                user_id: user._id,
                debate_id: debateId,
                evaluation_id: evaluation._id,
                argument_unit_id: weak.unit_id,
                criterion: weak.criterion,
                attempt: done + 1,
                input_type: body.input_type,
                state: written ? 'judging' : 'uploading',
                text: written ? body.content.trim() : null,
                recording_id: sound?._id ?? null,
                quota_day: day,
                time_factor: timeFactor(user),
                ...(written ? await practice.stamp(user, new Date(), session) : {}),
              },
              session,
            );
            if (written) await enqueue(row, requestId, session);
          },
        }));
      } catch (error) {
        // Two at once for the same argument: the first one is on its way.
        if (isDuplicate(error, 'attempts')) throw busy();
        throw error;
      }
      hurry(requestId);
      const row = await find(user._id, debateId, resourceId);
      const upload =
        row.state === 'uploading' ? await recordings.uploadFor(await recordings.get(row.recording_id)) : null;
      return { repair: presentRepair(row), upload };
    },

    /** The recording has arrived. Saying it twice changes nothing. @param {any} user @param {string} debateId @param {string} id @param {string} requestId */
    async submit(user, debateId, id, requestId) {
      const row = await find(user._id, debateId, id);
      if (row.state !== 'uploading') return presentRepair(row);
      const recording = await recordings.get(row.recording_id);
      await recordings.verify(recording);
      await inTransaction(db, async (session) => {
        const now = new Date();
        const changes = { state: 'listening', ...(await practice.stamp(user, now, session)) };
        const next = await repairs.advance(id, ['uploading'], changes, session);
        if (!next) return;
        const until = new Date(now.getTime() + limits.audio.unsubmitted_hours * HOUR_MS);
        await recordings.accept(recording, session, until);
        await enqueue(next, requestId, session);
      });
      hurry(requestId);
      return presentRepair(await repairs.get(id));
    },

    /** Only the part that failed runs again. @param {any} user @param {string} debateId @param {string} id @param {string} requestId */
    async retry(user, debateId, id, requestId) {
      const row = await find(user._id, debateId, id);
      if (row.state !== 'failed' || !row.retryable) {
        throw new AppError('DEBATE_STATE_CONFLICT', 'There is nothing to try again here.');
      }
      if (row.run >= MAX_RUNS) {
        throw new AppError('QUOTA_EXCEEDED', 'This try failed too often. Say it once more.');
      }
      await inTransaction(db, async (session) => {
        const changes = { state: row.text ? 'judging' : 'listening', error_code: null, retryable: false };
        const next = await repairs.again(id, changes, session);
        if (next) await enqueue(next, requestId, session);
      });
      hurry(requestId);
      return presentRepair(await repairs.get(id));
    },

    /** One job (JOB-03). @param {{id: string, requestId: string, signal: AbortSignal}} job */
    async run({ id, requestId, signal }) {
      let row = await repairs.get(id);
      const debate = row && (await debates.get(row.debate_id));
      if (!debate) return;
      try {
        if (row.state === 'listening') row = await listen(row, debate, { requestId, signal });
        if (row?.state !== 'judging') return;
        const evaluation = await evaluations.get(row.evaluation_id);
        const weak = evaluation?.result.report.weakest.find(({ unit_id: unit }) => unit === row.argument_unit_id);
        if (!weak) return;
        const first = (await triesOf(row.user_id, evaluation)).find(
          (item) => item.argument_unit_id === row.argument_unit_id && item.state === 'done',
        );
        const result = await ask(row, debate, weak, first?.level_before ?? null, { requestId, signal });
        if (result.status === 'refused') {
          await close(row, { code: null, retryable: false, reason: result.reason });
          return;
        }
        await save(row, result);
      } catch (error) {
        // Nothing gets better by trying again, so nobody waits for that.
        if (!(error instanceof AppError) || error.retryable || signal.aborted) throw error;
        await close(row, error);
        return;
      }
      logger.info({ event: 'repair.saved', repair_id: id, request_id: requestId });
    },
    /** No attempts are left. The words or the sound stay, so it can be tried again. @param {string} id @param {string} code */
    async fail(id, code) {
      const row = await repairs.get(id);
      if (row) await close(row, { code, retryable: true });
    },

    async sweep() {
      const before = (ms) => new Date(Date.now() - ms);
      for (const row of await repairs.stuck(['listening', 'judging'], before(STUCK_MS), BATCH)) {
        await close(row, { code: 'PROVIDER_TIMEOUT', retryable: true });
      }
      const never = before(limits.audio.unsubmitted_hours * HOUR_MS);
      for (const row of await repairs.stuck(['uploading'], never, BATCH)) {
        await inTransaction(db, (session) => makeRoom([row], session));
      }
    },
  };
}
