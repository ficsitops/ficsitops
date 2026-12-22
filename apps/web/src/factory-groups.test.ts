import assert from 'node:assert/strict';
import test from 'node:test';
import { floorColumns, keptFactories, suggestFactories } from './factory-groups.ts';
import type { NodeKind, PlanGraph } from './plan-graph.ts';

const node = (id: string, kind: NodeKind, layer: number) => ({ id, kind, entityId: id, layer, row: 0 });
const flow = (from: string, to: string, itemId: string, perMinute: number) => ({
  id: `${from}>${to}`,
  from,
  to,
  itemId,
  perMinute,
});
const solid = (itemId: string) => itemId !== 'fluid';

test('a small plan is one factory', () => {
  const graph: PlanGraph = {
    nodes: [node('ore', 'resource', 0), node('a', 'recipe', 1), node('b', 'recipe', 2), node('goal', 'target', 3)],
    flows: [flow('ore', 'a', 'ore', 60), flow('a', 'b', 'ingot', 60), flow('b', 'goal', 'plate', 40)],
    layers: 4,
    rows: 1,
  };
  const [only, ...rest] = suggestFactories(
    graph,
    new Map([
      ['a', 2],
      ['b', 3],
    ]),
    solid,
  );
  assert.equal(rest.length, 0);
  assert.deepEqual(only.nodes.sort(), ['a', 'b', 'goal', 'ore']);
  assert.equal(only.itemId, 'plate');
  assert.deepEqual(only.imports, [{ itemId: 'ore', perMinute: 60 }]);
  assert.deepEqual(only.exports, [{ itemId: 'plate', perMinute: 40 }]);
});

test('leaves out a power plant fed straight from raw resources, which no factory trades with', () => {
  const graph: PlanGraph = {
    nodes: [
      node('ore', 'resource', 0),
      node('coal', 'resource', 0),
      node('a', 'recipe', 1),
      node('goal', 'target', 2),
      node('plant', 'power', 1),
    ],
    flows: [flow('ore', 'a', 'ore', 60), flow('a', 'goal', 'plate', 40), flow('coal', 'plant', 'coal', 15)],
    layers: 3,
    rows: 2,
  };
  const [only, ...rest] = suggestFactories(
    graph,
    new Map([
      ['a', 2],
      ['plant', 1],
    ]),
    solid,
  );
  assert.equal(rest.length, 0);
  assert.deepEqual(only.nodes.sort(), ['a', 'goal', 'ore']);
  assert.deepEqual(only.imports, [{ itemId: 'ore', perMinute: 60 }]);
});

test('cuts where a part feeds several places, never through a pipe', () => {
  const graph: PlanGraph = {
    nodes: [
      node('ore', 'resource', 0),
      node('a', 'recipe', 1),
      node('d', 'recipe', 1),
      node('b', 'recipe', 2),
      node('c', 'recipe', 2),
      node('one', 'target', 3),
      node('two', 'target', 3),
    ],
    flows: [
      flow('ore', 'a', 'ore', 600),
      flow('a', 'b', 'ingot', 300),
      flow('a', 'c', 'ingot', 300),
      flow('d', 'c', 'fluid', 100),
      flow('b', 'one', 'frame', 10),
      flow('c', 'two', 'motor', 5),
    ],
    layers: 4,
    rows: 2,
  };
  const groups = suggestFactories(
    graph,
    new Map([
      ['a', 20],
      ['b', 20],
      ['c', 20],
      ['d', 10],
    ]),
    solid,
  );
  assert.deepEqual(
    groups.map(({ nodes }) => nodes.filter((id) => 'abcd'.includes(id)).sort()),
    [
      ['a', 'b'],
      ['c', 'd'],
    ],
  );
  const [frames, motors] = groups;
  assert.equal(frames.itemId, 'frame');
  assert.equal(frames.machines, 40);
  assert.deepEqual(frames.exports, [
    { itemId: 'frame', perMinute: 10 },
    { itemId: 'ingot', perMinute: 300 },
  ]);
  assert.equal(motors.itemId, 'motor');
  assert.deepEqual(motors.imports, [{ itemId: 'ingot', perMinute: 300 }]);
});

test('an empty plan has no factories', () => {
  assert.deepEqual(suggestFactories({ nodes: [], flows: [], layers: 0, rows: 0 }, new Map(), solid), []);
});

test('keeps the player’s factories, and places recipes that are new since', () => {
  const graph: PlanGraph = {
    nodes: [
      node('ore', 'resource', 0),
      node('a', 'recipe', 1),
      node('b', 'recipe', 2),
      node('c', 'recipe', 3),
      node('lone', 'recipe', 1),
      node('goal', 'target', 4),
    ],
    flows: [
      flow('ore', 'a', 'ore', 60),
      flow('a', 'b', 'ingot', 60),
      flow('b', 'c', 'plate', 40),
      flow('c', 'goal', 'frame', 5),
    ],
    layers: 5,
    rows: 1,
  };
  const groups = keptFactories(
    graph,
    new Map([
      ['a', 4],
      ['b', 3],
      ['c', 2],
      ['lone', 1],
    ]),
    [
      { name: 'Smelting', recipes: ['a'] },
      { name: 'Frames', recipes: ['c', 'gone'] },
    ],
  );
  assert.deepEqual(
    groups.map(({ name, nodes }) => [name, nodes.sort()]),
    [
      ['Smelting', ['a', 'b', 'ore']],
      ['Frames', ['c', 'goal']],
      ['Everything else', ['lone']],
    ],
  );
  assert.deepEqual(groups[1].imports, [{ itemId: 'plate', perMinute: 40 }]);
});

test('puts each factory after the ones it takes parts from, and cuts loops', () => {
  const ids = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
  assert.deepEqual(
    floorColumns(ids, [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
      { from: 'a', to: 'c' },
    ]),
    [['a', 'd'], ['b'], ['c']],
  );
  const loop = floorColumns(ids.slice(0, 2), [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'a' },
  ]);
  assert.deepEqual(loop.flat().sort(), ['a', 'b']);
});
