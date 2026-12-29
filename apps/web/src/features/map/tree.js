/**
 * The same content for both views: every point under the one it belongs to. The server has checked that this is a tree
 * (MAP-03). A point without a line stands on its own at the top.
 * @param {{nodes: any[], edges: {from: string, to: string, type: string}[]}} graph
 */
export function treeOf({ nodes, edges }) {
  const items = new Map(nodes.map((node) => [node.id, { node, edge: null, children: [] }]));
  for (const { from, to, type } of edges) {
    const [child, parent] = type === 'assumes' ? [items.get(to), items.get(from)] : [items.get(from), items.get(to)];
    if (!child || !parent) continue;
    child.edge = type;
    parent.children.push(child);
  }
  // The person's own points come first, and what they left out after them.
  for (const { children } of items.values()) children.sort((a, b) => Number(!!a.node.added) - Number(!!b.node.added));
  return Array.from(items.values()).filter(({ edge }) => edge === null);
}
