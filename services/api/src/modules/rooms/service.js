import { presentDebate, presentTurn } from '../debates/present.js';
import { presentDiscussion } from './discussion-state.js';

const TURNS = 100;
const OVER = ['completed', 'cancelled', 'expired'];

/**
 * One look at everything a room shows: the `state` event, and what a client asks for when it cannot listen (PRD 38).
 * @param {any} dependencies
 */
export function createRoom({ debates, turns, evaluations, audio, own, available, hasVoices, voicesAreOn }) {
  const present = (turn) => presentTurn(turn, audio.url);
  return {
    presentTurn: present,
    /** @param {any} userId @param {string} id */
    assertOwn: (userId, id) => own(userId, id),
    /** @param {any} userId @param {string} id */
    async snapshot(userId, id) {
      const debate = await own(userId, id);
      const [rows, evaluation] = await Promise.all([turns.page(userId, id, 0, TURNS), evaluations.state(id)]);
      const live = debate.live_state;
      return {
        terminal: OVER.includes(debate.status),
        data: {
          debate: presentDebate(debate, available),
          turns: rows.map(present),
          evaluation,
          live: live && {
            phase: live.phase,
            round: debate.rounds_completed,
            rounds: debate.config.rounds,
            ends_at: live.ends_at,
            offer: live.offer,
            voice_available:
              voicesAreOn() &&
              (debate.mode === 'group' ? hasVoices && debate.config.agent_voice : debate.config.voice !== null),
            group: debate.mode === 'group' ? presentDiscussion(live) : null,
          },
          server_time: new Date().toISOString(),
        },
      };
    },
    /** @param {string} id */
    beat: (id) => debates.beat(id),
  };
}
