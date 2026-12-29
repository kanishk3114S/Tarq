const NODES = new Set([
  ...['position', 'claim', 'reason', 'evidence', 'assumption', 'counterargument', 'rebuttal', 'conclusion'],
]);
const EDGES = new Set(['supports', 'attacks', 'answers', 'assumes']);
export const MOST_NODES = 40;

/** Which end stands under the other one. An assumption stands under the point that needs it. @param {{from: string, to: string, type: string}} edge */
const ends = ({ from, to, type }) => (type === 'assumes' ? { child: to, parent: from } : { child: from, parent: to });

/**
 * MAP-03. Whatever comes in, what goes out is valid: known types, no double names, a place for every node, no line into
 * nothing or to itself, no circle, one line up per node and 40 nodes at most. The order says what matters most.
 * Null when nothing is left that would be worth drawing.
 * @param {{nodes: any[], edges: any[]}} graph
 */
export function repairGraph({ nodes, edges }) {
  const kept = new Map();
  for (const node of nodes) {
    if (kept.size === MOST_NODES) break;
    if (NODES.has(node.type) && node.id && node.text?.trim() && node.quote && !kept.has(node.id))
      kept.set(node.id, node);
  }
  const parents = new Map();
  const reaches = (from, wanted) => {
    for (let id = from; id !== undefined; id = parents.get(id)) if (id === wanted) return true;
    return false;
  };
  const lines = [];
  for (const edge of edges) {
    const { child, parent } = ends(edge);
    if (!EDGES.has(edge.type) || !kept.has(child) || !kept.has(parent)) continue;
    // Walking up from the parent meets the child when they are one, or when the line would close a circle.
    if (parents.has(child) || reaches(parent, child)) continue;
    parents.set(child, parent);
    lines.push({ from: edge.from, to: edge.to, type: edge.type });
  }
  return lines.length ? { nodes: Array.from(kept.values()), edges: lines } : null;
}
