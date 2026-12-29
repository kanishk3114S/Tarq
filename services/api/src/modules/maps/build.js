import { normalise } from '../../platform/words.js';

const HOLDS = ['position', 'claim', 'conclusion', 'rebuttal', 'counterargument'];
const PARTS = { reasons: 'reason', evidence: 'evidence', assumptions: 'assumption' };
const same = (text) => normalise(text).join(' ');

/**
 * The points of a report as a graph (MAP-01). The judge says what kind each point is and what belongs to it, and the lines
 * follow from that by rule. No model draws them, so the same report always gives the same map.
 * @param {any} result
 */
export function buildGraph({ argument_units: units = [], report }) {
  const nodes = [];
  const edges = [];
  const node = (id, type, text, quote, more = {}) => {
    nodes.push({ id, type, text, quote, strength: null, added: null, ...more });
    return id;
  };
  const link = (from, to, type) => edges.push({ from, to, type });
  const ids = new Set(units.map(({ id }) => id));
  const root =
    units.find(({ type }) => type === 'position') ??
    units.find(({ type, role }) => type === 'claim' && role === 'main') ??
    units.find(({ type }) => type === 'claim');
  /** What a point names as its own reason, evidence or assumption, by id or in the same words. */
  const owners = new Map();
  for (const unit of units)
    for (const [key, type] of Object.entries(PARTS))
      for (const text of unit[key]) {
        const part = units.find((item) => item !== unit && (item.id === text || same(item.text) === same(text)));
        if (part && !owners.has(part.id)) owners.set(part.id, { owner: unit.id, type });
      }

  for (const unit of units) node(unit.id, unit.type, unit.text, unit.quote, { strength: unit.strength });
  for (const [index, { id, type }] of units.entries()) {
    if (id === root?.id) continue;
    const before = (types) => units.slice(0, index).findLast((unit) => types.includes(unit.type))?.id;
    const named = owners.get(id);
    if (type === 'rebuttal' && before(['counterargument'])) link(id, before(['counterargument']), 'answers');
    else if (type === 'counterargument') link(id, root?.id, 'attacks');
    else if (named) named.type === 'assumption' ? link(named.owner, id, 'assumes') : link(id, named.owner, 'supports');
    else if (type === 'assumption') link(before(HOLDS) ?? root?.id, id, 'assumes');
    else if (type === 'reason' || type === 'evidence') link(id, before(HOLDS) ?? root?.id, 'supports');
    else link(id, root?.id, 'supports');
  }
  for (const [kind, texts] of [
    ['counterargument', report?.missed_counterarguments ?? []],
    ['perspective', report?.missing_perspectives ?? []],
  ])
    for (const [index, text] of texts.entries()) {
      if (!root) continue;
      link(node(`${kind}-${index + 1}`, 'counterargument', text, root.quote, { added: kind }), root.id, 'attacks');
    }
  for (const unit of units)
    for (const [key, type] of Object.entries(PARTS))
      for (const [index, text] of unit[key].entries()) {
        if (ids.has(text) || units.some((item) => same(item.text) === same(text))) continue;
        // Nobody says an assumption aloud. The report found it, so it is marked as added.
        const more = { added: type === 'assumption' ? 'assumption' : null };
        const id = node(`${unit.id}-${key}-${index + 1}`, type, text, unit.quote, more);
        if (type === 'assumption') link(unit.id, id, 'assumes');
        else link(id, unit.id, 'supports');
      }
  return { nodes, edges };
}
