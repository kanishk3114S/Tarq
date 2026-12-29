import { buildGraph } from './build.js';
import { repairGraph } from './repair.js';

const hidden = (reason) => ({ status: 'unavailable', reason, nodes: [], edges: [] });

/** The map of one debate (PRD 23.4), worked out from its report each time. @param {{evaluations: any, own: (userId: any, id: string) => Promise<any>}} dependencies */
export function createMaps({ evaluations, own }) {
  return {
    /** @param {any} userId @param {string} debateId */
    async get(userId, debateId) {
      const debate = await own(userId, debateId);
      const row = await evaluations.ofDebate(debate._id);
      if (row?.status !== 'ready') return hidden('no_report');
      // Reports made before Phase 7 did not keep the points. Guessing them now would be made up.
      if (!row.result.argument_units) return hidden('older_report');
      const graph = repairGraph(buildGraph(row.result));
      return graph ? { status: 'ready', reason: null, ...graph } : hidden('too_little');
    },
  };
}
