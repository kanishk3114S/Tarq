import { presentDebate } from '../debates/present.js';
import { MODES } from '../debates/model.js';
import { nextAction } from './next-action.js';

const RECENT = 5;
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
 * @param {{debates: any, evaluations: any, repairs: any, progress: any, practice: any, setup: (user: any) => Promise<{modes: object}>, needed: number, modes: readonly string[], logger: import('pino').Logger}} dependencies
 */
export function createDashboard({ debates, evaluations, repairs, progress, practice, setup, needed, modes, logger }) {
  const present = (debate) => presentDebate(debate, modes);

  /** The weakest argument of the newest report, as long as nobody has tried it again (PRD 23.1). */
  async function unrepaired(userId) {
    const [newest] = await evaluations.newestReady(userId, 1);
    const weakest = newest?.result.report.weakest[0];
    if (!weakest) return null;
    const tries = await repairs.ofDebate(userId, newest.debate_id);
    return tries.some(({ argument_unit_id: unit }) => unit === weakest.unit_id) ? null : newest;
  }

  /** @param {any} user @param {string} requestId */
  return async (user, requestId) => {
    const id = user._id;
    /**
     * Each question is asked once, also when two blocks need the answer. A Mongoose query runs again each time it is
     * awaited and refuses to, so it becomes a promise first. Whoever needs the answer handles its failure.
     */
    const once = (question) => {
      const answer = Promise.resolve(question);
      answer.catch(() => {});
      return answer;
    };
    const unfinished = once(Promise.all(['active', 'paused', 'draft'].map((status) => debates.newestOf(id, [status]))));
    const recent = once(debates.list(id, { limit: RECENT }));
    const scored = once(debates.history(id));
    const skills = once(progress.skills(id));
    const today = once(practice.today(user));
    const blocks = {
      resume: async () => {
        const [active, paused] = await unfinished;
        const running = active ?? paused;
        return running ? present(running) : null;
      },
      next_action: async () => {
        const [[active, paused, draft], unopened, weak, tried, { weakest }, daily, latest] = await Promise.all([
          unfinished,
          evaluations.unopened(id),
          unrepaired(id),
          debates.modesTried(id),
          skills,
          today,
          recent,
        ]);
        return nextAction({
          running: active ?? paused,
          draft,
          unopened,
          unrepaired: weak,
          tried,
          weakest,
          daily,
          recent: latest,
        });
      },
      quick_start: async () => (await setup(user)).modes,
      skills: async () => {
        const [{ length }, { strongest, weakest }] = await Promise.all([scored, skills]);
        return { scored_debates: length, needed, strongest, weakest };
      },
      daily: async () => {
        const { topic, debate_id: debateId, streak } = await today;
        const { id: topicId, titles, category } = topic ?? {};
        return {
          topic: topic && { id: topicId, title: titles[user.debate_language] ?? titles.en, category },
          debate_id: debateId,
          streak,
        };
      },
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
