import { presentDebate } from '../debates/present.js';
import { MODES } from '../debates/model.js';

const RECENT = 5;
const byActivity = (left, right) => right.last_activity_at.getTime() - left.last_activity_at.getTime();

/** PRD 20, first match wins. Reports, repairs and skills join when they exist. */
function nextAction({ running, draft, tried, last }) {
  if (running) return { kind: 'continue_debate', mode: running.mode, debate_id: running._id };
  if (draft) return { kind: 'finish_setup', mode: draft.mode, debate_id: draft._id };
  if (!tried.length) return { kind: 'first_debate', mode: null, debate_id: null };
  const untried = MODES.find((mode) => !tried.includes(mode));
  if (untried) return { kind: 'try_mode', mode: untried, debate_id: null };
  return { kind: 'debate_again', mode: last?.mode ?? null, debate_id: null };
}

/** @param {{mode: string, score_summary: {total: number}}[]} scored Newest first. */
const scoresByMode = (scored) =>
  Object.fromEntries(
    MODES.map((mode) => {
      const totals = scored.filter((debate) => debate.mode === mode).map(({ score_summary: score }) => score.total);
      return [mode, { latest: totals[0] ?? null, best: totals.length ? Math.max(...totals) : null }];
    }),
  );

/**
 * DASH-02: the whole page in one answer. DASH-03: a block that fails says so and takes nothing else with it.
 * @param {{debates: ReturnType<typeof import('../debates/repository.js').createDebateRepository>, setup: (user: any) => Promise<{modes: object}>, needed: number, modes: readonly string[], logger: import('pino').Logger}} dependencies
 */
export function createDashboard({ debates, setup, needed, modes, logger }) {
  const present = (debate) => presentDebate(debate, modes);
  /** @param {any} user @param {string} requestId */
  return async (user, requestId) => {
    const id = user._id;
    // Each question is asked once, also when two blocks need the answer. A Mongoose query runs again each time it
    // is awaited and refuses to, so it becomes a promise first.
    const unfinished = Promise.all(['active', 'paused', 'draft'].map((status) => debates.newestOf(id, [status])));
    const recent = Promise.resolve(debates.list(id, { limit: RECENT }));
    const scored = Promise.resolve(debates.scored(id));
    const blocks = {
      resume: async () => {
        const [active, paused] = await unfinished;
        const running = active ?? paused;
        return running ? present(running) : null;
      },
      next_action: async () => {
        const [[active, paused, draft], tried, latest] = await Promise.all([
          unfinished,
          debates.modesTried(id),
          recent,
        ]);
        return nextAction({ running: active ?? paused, draft, tried, last: latest.toSorted(byActivity)[0] });
      },
      quick_start: async () => (await setup(user)).modes,
      skills: async () => ({ scored_debates: (await scored).length, needed }),
      scores: async () => scoresByMode(await scored),
      recent: async () => (await recent).map(present),
    };
    const answers = await Promise.all(
      Object.entries(blocks).map(async ([name, load]) => {
        try {
          return [name, { ok: true, data: await load() }];
        } catch (error) {
          logger.error({ event: 'dashboard.block_failed', block: name, request_id: requestId, err: error });
          return [name, { ok: false, data: null }];
        }
      }),
    );
    return Object.fromEntries(answers);
  };
}
