import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import loadHighs from 'highs';
import { highsSolver } from '../../../packages/solver/src/linear-program.ts';
import { loadProductionDataset, type Operation } from '../../../packages/solver/src/load-dataset.ts';
import { planFactory } from '../../../packages/solver/src/plan-factory.ts';
import { defaultDraft, draftRequest, labelFor, type PlanDraft } from './game-data.ts';
import { planGraph, recipeNode, traceNode, type PlanFlow } from './plan-graph.ts';

const solve = highsSolver(await loadHighs());
async function graphFor(path: string | URL, change: Partial<PlanDraft>) {
  const loaded = await loadProductionDataset(JSON.parse(readFileSync(path, 'utf8')));
  assert.ok(loaded.ok);
  const { request } = draftRequest(loaded, { ...defaultDraft(loaded), ...change });
  assert.ok(request);
  const plan = planFactory(loaded, request, solve);
  assert.ok(plan.status === 'optimal', JSON.stringify(plan));
  return { plan, request, graph: planGraph(plan, request, loaded.operations) };
}
const total = (flows: readonly PlanFlow[]) => flows.reduce((sum, { perMinute }) => sum + perMinute, 0);
function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) <= 1e-5 * Math.max(1, expected), `expected ${expected}, got ${actual}`);
}
const sample = new URL('./sample/dataset.json', import.meta.url);

test('flows match the plan, and nodes never share a place', async () => {
  const { plan, request, graph } = await graphFor(sample, {
    targets: [
      { key: 1, itemId: 'Desc_SynthPlate_C', rate: '60' },
      { key: 2, itemId: 'Desc_SynthMash_C', rate: '10' },
    ],
    supplies: [{ key: 3, itemId: 'Desc_SynthPlate_C', rate: '5' }],
  });
  for (const { itemId, perMinute } of request.targets)
    near(total(graph.flows.filter(({ to }) => to === `target:${itemId}`)), perMinute);
  for (const { itemId, perMinute } of plan.resources)
    near(total(graph.flows.filter(({ from }) => from === `resource:${itemId}`)), perMinute);
  near(total(graph.flows.filter(({ from }) => from === 'supply:Desc_SynthPlate_C')), 5);
  assert.ok(graph.nodes.some(({ kind }) => kind === 'surplus'));
  assert.equal(new Set(graph.nodes.map(({ layer, row }) => `${layer}/${row}`)).size, graph.nodes.length);
});

test('keeps every flow the plan has, however small, and one node for each station', () => {
  const operation = (buildingId: string) =>
    ({
      recipeId: 'Mix',
      buildingId,
      amplification: { kind: 'none' },
      clock: { kind: 'fixed', ratio: 1 },
      baseCyclesPerMinute: 1,
      power: { kind: 'fixed', baseMw: 1, clockExponent: 1 },
      inputs: [{ itemId: 'Ore', amount: 1 }],
      outputs: [
        { itemId: 'Plate', amount: 1 },
        { itemId: 'Dust', amount: 1e-7 },
      ],
    }) as unknown as Operation;
  const row = (buildingId: string) => ({ recipeId: 'Mix', buildingId, cyclesPerMinute: 1, machineEquivalents: 1 });
  const plan = {
    status: 'optimal',
    operations: [row('Press'), row('Mixer')],
    resources: [{ itemId: 'Ore', perMinute: 2 }],
    supplies: [],
    surplus: [{ itemId: 'Dust', perMinute: 2e-7, sink: 'allowed' }],
  } as unknown as Parameters<typeof planGraph>[0];
  const request = { targets: [{ itemId: 'Plate', perMinute: 2 }] } as unknown as Parameters<typeof planGraph>[1];
  const { nodes, flows } = planGraph(plan, request, [operation('Press'), operation('Mixer')]);
  const dust = flows.filter(({ itemId }) => itemId === 'Dust');
  assert.deepEqual(
    dust.map(({ from, to }) => [from, to]),
    [
      [recipeNode(row('Press')), 'surplus:Dust'],
      [recipeNode(row('Mixer')), 'surplus:Dust'],
    ],
  );
  for (const { perMinute } of dust) assert.ok(Math.abs(perMinute / 1e-7 - 1) < 1e-9);
  assert.deepEqual(
    nodes.filter(({ kind }) => kind === 'recipe').map(({ entityId, buildingId }) => [entityId, buildingId]),
    [
      ['Mix', 'Press'],
      ['Mix', 'Mixer'],
    ],
  );
});

test('tracing follows each direction and survives loops', () => {
  const flow = (from: string, to: string) => ({ id: `${from}${to}`, from, to, itemId: 'x', perMinute: 1 });
  const flows = [flow('a', 'b'), flow('b', 'c'), flow('c', 'b'), flow('b', 'd'), flow('e', 'd')];
  assert.deepEqual([...traceNode(flows, 'b').nodes].sort(), ['a', 'b', 'c', 'd']);
  assert.deepEqual([...traceNode(flows, 'e').nodes].sort(), ['d', 'e']);
});

test('reports rows that cannot be solved', async () => {
  const loaded = await loadProductionDataset(JSON.parse(readFileSync(sample, 'utf8')));
  assert.ok(loaded.ok);
  const problems = (...rates: string[]) => {
    const targets = rates.map((rate, key) => ({ key, itemId: 'Desc_SynthPlate_C', rate }));
    const { request, problems: found } = draftRequest(loaded, { ...defaultDraft(loaded), targets });
    return [request === null, [...found.values()]];
  };
  assert.deepEqual(problems('5'), [false, []]);
  assert.deepEqual(problems(''), [true, ['Enter a rate of zero or more']]);
  assert.deepEqual(problems('-1'), [true, ['Enter a rate of zero or more']]);
  assert.deepEqual(problems('5', '5'), [true, ['This item is already listed']]);
  assert.deepEqual(problems('0'), [true, []]);
  assert.equal(labelFor(null, 'Desc_SynthPlate_C'), 'Synth Plate');
});

const installed = process.env.FICSITOPS_INSTALLED_DATASET;
test('lays out late-game plans', { skip: !installed }, async () => {
  const items = [
    'Desc_SpaceElevatorPart_9_C',
    'Desc_SpaceElevatorPart_10_C',
    'Desc_SpaceElevatorPart_12_C',
    'Desc_NuclearFuelRod_C',
  ];
  const started = performance.now();
  const { graph } = await graphFor(installed!, { targets: items.map((itemId, key) => ({ key, itemId, rate: '2' })) });
  assert.ok(graph.nodes.length > 60);
  assert.equal(new Set(graph.nodes.map(({ layer, row }) => `${layer}/${row}`)).size, graph.nodes.length);
  const at = new Map(graph.nodes.map((node) => [node.id, node.layer]));
  const backwards = graph.flows.filter(({ from, to }) => at.get(from)! >= at.get(to)!);
  console.log(
    graph.nodes.length,
    'nodes',
    graph.flows.length,
    'flows',
    graph.layers,
    'x',
    graph.rows,
    'backwards',
    backwards.length,
    Math.round(performance.now() - started),
    'ms',
  );
});
