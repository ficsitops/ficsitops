import assert from 'node:assert/strict';
import { test } from 'node:test';
import loadHighs from 'highs';
import { highsSolver } from '../src/linear-program.ts';
import type { loadProductionDataset, Operation } from '../src/load-dataset.ts';
import { planFactory, type FactoryRequest } from '../src/plan-factory.ts';

type Loaded = Extract<Awaited<ReturnType<typeof loadProductionDataset>>, { ok: true }>;
const solve = highsSolver(await loadHighs());
const item = (resource: boolean) => ({
  form: 'solid',
  unit: 'item',
  resource,
  fuelEnergyMjPerUnit: null,
  sink: { kind: 'unknown' },
});
const press = {
  recipeId: 'Plate',
  buildingId: 'Press',
  content: 'base',
  variant: 'standard',
  baseCyclesPerMinute: 10,
  inputs: [{ itemId: 'Ore', amount: 3, unit: 'item' }],
  outputs: [{ itemId: 'Plate', amount: 2, unit: 'item' }],
  recipeAvailability: { kind: 'always' },
  buildingAvailability: { kind: 'always' },
  requiresCapacityBound: false,
  clock: {
    kind: 'adjustable',
    ratio: { min: 0.01, max: 2.5 },
    withoutShardsMax: 1,
    incrementPerShard: 0.5,
    maxShards: 3,
  },
  amplification: { kind: 'none' },
  power: { kind: 'fixed', baseMw: 10, clockExponent: 1.321929 },
} satisfies Operation;
const world = (basePowerMw = 75) =>
  ({
    dataset: {
      items: {
        Ore: item(true),
        Plate: item(false),
        Rod: item(true),
        Waste: item(false),
        Desc_Coal_C: item(true),
        Desc_Water_C: { ...item(true), form: 'liquid', unit: 'm3' },
      },
      buildings: {
        Build_WaterPump_C: { activePower: { kind: 'fixed', baseMw: 20, clockExponent: 1.321929 } },
        Build_GeneratorCoal_C: {
          clock: {
            kind: 'adjustable',
            ratio: { min: 0.01, max: 2.5 },
            withoutShardsMax: 1,
            incrementPerShard: 0.5,
            maxShards: 3,
          },
        },
      },
    },
    operations: [press],
    extractionSources: [
      { itemId: 'Desc_Water_C', buildingId: 'Build_WaterPump_C', placement: 'waterBody', baseOutputPerMinute: 120 },
      { itemId: 'Ore', buildingId: 'Build_MinerMk1_C', placement: 'node', baseOutputPerMinute: 60 },
    ],
    powerSources: [
      {
        kind: 'fuel',
        buildingId: 'Build_GeneratorCoal_C',
        basePowerMw,
        dispatch: 'nameplate',
        fuelModes: [
          {
            fuelItemId: 'Desc_Coal_C',
            energyMjPerUnit: 300,
            baseFuelPerMinute: 15,
            outputsPerFuelUnit: [],
            supplementalPerMinuteAtBase: [{ itemId: 'Desc_Water_C', amount: 45 }],
          },
          {
            fuelItemId: 'Rod',
            energyMjPerUnit: 22500,
            baseFuelPerMinute: 0.2,
            outputsPerFuelUnit: [{ itemId: 'Waste', amount: 50 }],
            supplementalPerMinuteAtBase: [],
          },
        ],
      },
    ],
  }) as unknown as Loaded;
const request = (coal: number | null = null): FactoryRequest => ({
  targets: [{ itemId: 'Plate', perMinute: 400 }],
  recipeIds: ['Plate'],
  resources: [
    { itemId: 'Ore', maxPerMinute: null, weight: 1 },
    { itemId: 'Desc_Coal_C', maxPerMinute: coal, weight: 1 },
    { itemId: 'Desc_Water_C', maxPerMinute: null, weight: 0 },
  ],
  power: { buildingId: 'Build_GeneratorCoal_C', fuelItemId: 'Desc_Coal_C' },
});

test('a factory plans the coal and water for its own generators', () => {
  const plan = planFactory(world(), request(), solve);
  assert.ok(plan.status === 'optimal' && plan.plant, JSON.stringify(plan));
  assert.deepEqual(
    { ...plan.plant, leftOut: undefined },
    {
      buildingId: 'Build_GeneratorCoal_C',
      fuelItemId: 'Desc_Coal_C',
      generators: 4,
      shards: 0,
      capacityMw: 300,
      peakMw: 240,
      waterExtractors: 2,
      burns: [
        { itemId: 'Desc_Coal_C', perMinute: 60 },
        { itemId: 'Desc_Water_C', perMinute: 180 },
      ],
      mining: [],
      waste: [],
      leftOut: undefined,
      sources: [
        {
          buildingId: 'Build_GeneratorCoal_C',
          fuelItemId: 'Desc_Coal_C',
          generators: 4,
          clock: 1,
          shards: 0,
          capacityMw: 300,
          burns: [
            { itemId: 'Desc_Coal_C', perMinute: 60 },
            { itemId: 'Desc_Water_C', perMinute: 180 },
          ],
          waste: [],
        },
      ],
    },
  );
  assert.deepEqual(plan.plant.leftOut, ['Build_MinerMk1_C']);
  assert.deepEqual(plan.resources.map(({ itemId, perMinute }) => [itemId, perMinute]).sort(), [
    ['Desc_Coal_C', 60],
    ['Desc_Water_C', 180],
    ['Ore', 600],
  ]);
});

test('counts the miners in the peak when the request says what they draw', () => {
  const plan = planFactory(
    world(),
    { ...request(), mining: [{ itemId: 'Ore', buildingId: 'Build_MinerMk1_C', perExtractor: 60, mw: 5 }] },
    solve,
  );
  assert.ok(plan.status === 'optimal' && plan.plant, JSON.stringify(plan));
  assert.deepEqual(plan.plant.mining, [{ itemId: 'Ore', buildingId: 'Build_MinerMk1_C', count: 10, mw: 50 }]);
  assert.deepEqual([plan.plant.generators, plan.plant.peakMw, plan.plant.leftOut], [4, 290, []]);
});

test('burns fuel that leaves waste, and says how much waste goes to storage', () => {
  const rods = {
    ...request(),
    power: { buildingId: 'Build_GeneratorCoal_C', fuelItemId: 'Rod' },
    resources: [...request().resources, { itemId: 'Rod', maxPerMinute: null, weight: 1 }],
  };
  const plan = planFactory(world(), rods, solve);
  assert.ok(plan.status === 'optimal' && plan.plant, JSON.stringify(plan));
  assert.equal(plan.plant.generators, 3);
  assert.deepEqual(
    plan.plant.waste.map(({ itemId, perMinute }) => [itemId, Math.round(perMinute * 1e9) / 1e9]),
    [['Waste', 30]],
  );
});

test('mixes a fixed number of one generator with another that covers the rest', () => {
  const mixed = {
    ...request(),
    resources: [...request().resources, { itemId: 'Rod', maxPerMinute: null, weight: 1 }],
    power: {
      buildingId: 'Build_GeneratorCoal_C',
      fuelItemId: 'Desc_Coal_C',
      also: [{ buildingId: 'Build_GeneratorCoal_C', fuelItemId: 'Rod', generators: 2 }],
    },
  };
  const plan = planFactory(world(), mixed, solve);
  assert.ok(plan.status === 'optimal' && plan.plant, JSON.stringify(plan));
  assert.deepEqual([plan.plant.generators, plan.plant.capacityMw, plan.plant.peakMw], [1, 225, 220]);
  assert.deepEqual(
    plan.plant.sources.map(({ fuelItemId, generators }) => [fuelItemId, generators]),
    [
      ['Desc_Coal_C', 1],
      ['Rod', 2],
    ],
  );
  assert.deepEqual(
    plan.plant.burns.map(({ itemId, perMinute }) => [itemId, Math.round(perMinute * 1e9) / 1e9]),
    [
      ['Desc_Coal_C', 15],
      ['Desc_Water_C', 45],
      ['Rod', 0.4],
    ],
  );
  assert.deepEqual(
    plan.plant.waste.map(({ itemId, perMinute }) => [itemId, Math.round(perMinute * 1e9) / 1e9]),
    [['Waste', 20]],
  );
  const covered = planFactory(
    world(),
    { ...mixed, power: { ...mixed.power, also: [{ ...mixed.power.also[0], generators: 4 }] } },
    solve,
  );
  assert.ok(covered.status === 'optimal' && covered.plant);
  assert.deepEqual([covered.plant.generators, covered.plant.capacityMw], [0, 300]);
});

test('overclocked generators make more each, burn more each, and need Power Shards', () => {
  const plan = planFactory(world(), { ...request(), power: { ...request().power!, clock: 2.5 } }, solve);
  assert.ok(plan.status === 'optimal' && plan.plant, JSON.stringify(plan));
  assert.deepEqual(
    [plan.plant.generators, plan.plant.capacityMw, plan.plant.peakMw, plan.plant.waterExtractors],
    [2, 375, 240, 2],
  );
  assert.deepEqual(
    plan.plant.burns.map(({ itemId, perMinute }) => [itemId, perMinute]),
    [
      ['Desc_Coal_C', 75],
      ['Desc_Water_C', 225],
    ],
  );
  assert.deepEqual([plan.plant.shards, plan.plant.sources[0].clock, plan.totals.shards], [6, 2.5, 6]);
  const capped = planFactory(world(), { ...request(), power: { ...request().power!, clock: 9 } }, solve);
  assert.ok(capped.status === 'optimal' && capped.plant);
  assert.equal(capped.plant.sources[0].clock, 2.5);
});

test('says when there is too little coal, or the plant can never keep up', () => {
  const short = planFactory(world(), request(50), solve);
  assert.ok(short.status === 'infeasible');
  assert.deepEqual(
    short.unmet.map(({ itemId }) => itemId),
    ['Desc_Coal_C'],
  );
  const hopeless = planFactory(world(1), request(), solve);
  assert.deepEqual(hopeless, {
    status: 'failed',
    message: 'This plan cannot power itself: its generators need more power than they make',
  });
  const wrong = planFactory(
    world(),
    { ...request(), power: { buildingId: 'Build_GeneratorCoal_C', fuelItemId: 'Plate' } },
    solve,
  );
  assert.equal(wrong.status, 'invalid');
});
