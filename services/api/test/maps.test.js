import { describe, expect, test } from 'vitest';
import { buildGraph } from '../src/modules/maps/build.js';
import { MOST_NODES, repairGraph } from '../src/modules/maps/repair.js';
import { createMaps } from '../src/modules/maps/service.js';
import { assertContract } from '../src/platform/contracts.js';

const quote = (text) => ({ segment_id: 'U1.1', text, turn_id: 'U1', start_ms: null, end_ms: null });
const unit = (id, type, changes = {}) => ({
  ...{ id, type, role: 'supporting', text: `The point ${id}`, strength: 3, quote: quote(`words of ${id}`) },
  ...{ reasons: [], evidence: [], assumptions: [], ...changes },
});
const NOTHING = { missing_perspectives: [], missed_counterarguments: [] };
const graph = (units, report = {}) =>
  repairGraph(buildGraph({ argument_units: units, report: { ...NOTHING, ...report } }));
const lines = ({ edges }) => edges.map(({ from, type, to }) => `${from} ${type} ${to}`);
const node = (id, type = 'claim') => ({ id, type, text: id, quote: quote(id), strength: null, added: null });

describe('from a report to a graph (MAP-01, MAP-02)', () => {
  test('every kind of point has its line', () => {
    const made = graph([
      unit('a1', 'position'),
      unit('a2', 'claim'),
      unit('a3', 'reason'),
      unit('a4', 'evidence'),
      unit('a5', 'assumption'),
      unit('a6', 'counterargument'),
      unit('a7', 'rebuttal'),
      unit('a8', 'conclusion'),
    ]);
    expect(lines(made)).toEqual([
      'a2 supports a1',
      'a3 supports a2',
      'a4 supports a2',
      'a2 assumes a5',
      'a6 attacks a1',
      'a7 answers a6',
      'a8 supports a1',
    ]);
  });
  test('a reason goes to the point that names it, by id or in the same words, and stands there once', () => {
    const made = graph([
      unit('a1', 'position'),
      unit('a2', 'claim', { reasons: ['a4'], evidence: ['The point A5!'] }),
      unit('a3', 'claim', { reasons: ['Because it rains.'], assumptions: ['Rain is bad.'] }),
      unit('a4', 'reason'),
      unit('a5', 'evidence'),
    ]);
    expect(lines(made)).toEqual([
      'a2 supports a1',
      'a3 supports a1',
      'a4 supports a2',
      'a5 supports a2',
      'a3-reasons-1 supports a3',
      'a3 assumes a3-assumptions-1',
    ]);
    const [reason, assumption] = made.nodes.slice(-2);
    expect(reason).toMatchObject({ type: 'reason', added: null, quote: quote('words of a3') });
    expect(assumption).toMatchObject({ type: 'assumption', added: 'assumption', quote: quote('words of a3') });
  });
  test('what was missing is marked as added and speaks against the position', () => {
    const made = graph([unit('a1', 'position')], {
      missed_counterarguments: ['It costs money.'],
      missing_perspectives: ['What drivers think.'],
    });
    expect(made.nodes.slice(1).map(({ added, type }) => [added, type])).toEqual([
      ['counterargument', 'counterargument'],
      ['perspective', 'counterargument'],
    ]);
    expect(lines(made)).toEqual(['counterargument-1 attacks a1', 'perspective-1 attacks a1']);
    expect(made.nodes.every(({ quote: place }) => place.text)).toBe(true);
  });
  test('without a position the main claim carries the rest, and a rebuttal needs no counterargument', () => {
    const made = graph([unit('a1', 'claim'), unit('a2', 'claim', { role: 'main' }), unit('a3', 'rebuttal')]);
    expect(lines(made)).toEqual(['a1 supports a2', 'a3 supports a2']);
  });
  test('two points that name each other do not make a circle', () => {
    const made = graph([
      unit('a1', 'position'),
      unit('a2', 'claim', { reasons: ['a3'] }),
      unit('a3', 'claim', { reasons: ['a2'] }),
    ]);
    expect(made.nodes).toHaveLength(3);
    expect(made.edges.length).toBeLessThanOrEqual(2);
  });
});

describe('a valid graph, whatever comes in (MAP-03)', () => {
  const edge = (from, to, type = 'supports') => ({ from, to, type });
  test('lines into nothing, to itself, twice, in a circle or of an unknown kind are gone', () => {
    const made = repairGraph({
      nodes: [node('a'), node('b'), node('c'), node('a'), node('d', 'opinion'), { ...node('e'), quote: null }],
      edges: [
        ...[edge('b', 'a'), edge('b', 'a'), edge('a', 'a'), edge('a', 'zz'), edge('a', 'd'), edge('a', 'e')],
        ...[edge('c', 'b'), edge('a', 'c'), edge('a', 'c', 'likes'), edge('c', 'a')],
      ],
    });
    expect(made.nodes.map(({ id }) => id)).toEqual(['a', 'b', 'c']);
    expect(lines(made)).toEqual(['b supports a', 'c supports b']);
  });
  test('forty points at most, the first ones, with no line to one that is gone', () => {
    const units = Array.from({ length: 40 }, (_, i) =>
      unit(`a${i + 1}`, i ? 'claim' : 'position', { reasons: [`Reason ${i}`] }),
    );
    const made = graph(units, { missing_perspectives: ['Somebody else.'] });
    expect(made.nodes).toHaveLength(MOST_NODES);
    const ids = new Set(made.nodes.map(({ id }) => id));
    expect(made.edges.every(({ from, to }) => ids.has(from) && ids.has(to) && from !== to)).toBe(true);
    expect(made.edges).toHaveLength(39);
  });
  test('nothing worth drawing is null', () => {
    expect(repairGraph({ nodes: [node('a'), node('b')], edges: [] })).toBeNull();
    expect(graph([])).toBeNull();
  });
});

describe('the answer', () => {
  const answer = async (row) => {
    const maps = createMaps({ evaluations: { ofDebate: async () => row }, own: async () => ({ _id: 'dbt_1' }) });
    const made = await maps.get('u', 'dbt_1');
    assertContract('argument-map', made);
    return made;
  };
  test('a map, or the honest reason why there is none', async () => {
    const units = [unit('a1', 'position'), unit('a2', 'claim')];
    const result = (argument_units) => ({ status: 'ready', result: { argument_units, report: NOTHING } });
    expect(await answer(result(units))).toMatchObject({ status: 'ready', reason: null });
    expect(await answer(result(undefined))).toMatchObject({ status: 'unavailable', reason: 'older_report' });
    expect(await answer(result(units.slice(0, 1)))).toMatchObject({ status: 'unavailable', reason: 'too_little' });
    for (const row of [null, { status: 'running' }, { status: 'not_scored', result: {} }])
      expect(await answer(row)).toMatchObject({ status: 'unavailable', reason: 'no_report' });
  });
});
