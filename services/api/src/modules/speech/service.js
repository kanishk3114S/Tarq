import { RANGE_NEEDED, comfortableRange, measure } from './measure.js';

const DEBATES = 20;

/**
 * How somebody speaks (PRD 22.2): from their own recordings, for them only, and always apart from the score. Nothing that
 * scores may import from this folder, and `check:static` refuses it (SPEECH-02).
 * @param {{debates: any, turns: any, transcripts: any}} dependencies
 */
export function createSpeech({ debates, turns, transcripts }) {
  return {
    /** Newest first. Worked out from the original words every time, so there is nothing to go stale. @param {any} userId */
    async of(userId) {
      const heard = await transcripts.recentOf(userId);
      const [counted, known] = await Promise.all([
        turns.counted(heard.map(({ turn_id: id }) => id)),
        debates.finishedAmong(userId, Array.from(new Set(heard.map(({ debate_id: id }) => id)))),
      ]);
      const said = Map.groupBy(
        heard.filter(({ turn_id: id }) => counted.has(id)),
        ({ debate_id: id }) => id,
      );
      const rows = known
        .filter(({ _id: id }) => said.has(id))
        .slice(0, DEBATES)
        .map((debate) => ({
          debate_id: debate._id,
          title: debate.topic.title,
          mode: debate.mode,
          language: debate.language,
          spoken_at: debate.ended_at.toISOString(),
          ...measure(said.get(debate._id).toSorted((a, b) => counted.get(a.turn_id) - counted.get(b.turn_id))),
        }));
      // Hindi and English have their own speed, so a range is within one language.
      const ranges = Array.from(
        Map.groupBy(rows, ({ language }) => language),
        ([language, same]) => {
          const paces = same.map(({ pace }) => pace);
          return {
            language,
            debates: paces.filter((pace) => pace !== null).length,
            range: comfortableRange(paces),
          };
        },
      );
      return { debates: rows, ranges, range_needs: RANGE_NEEDED };
    },
  };
}
