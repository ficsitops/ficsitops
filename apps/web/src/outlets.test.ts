import assert from 'node:assert/strict';
import { test } from 'node:test';
import loadHighs from 'highs';
import { highsSolver } from '../../../packages/solver/src/linear-program.ts';
import type { Operation } from '../../../packages/solver/src/load-dataset.ts';
import { planFactory, type FactoryRequest } from '../../../packages/solver/src/plan-factory.ts';
import type { Loaded } from './game-data.ts';
import { largerAttempt, outletsFrom, outletsToTry, rankOutlets, type Outlet } from './outlets.ts';

const solve = highsSolver(await loadHighs());
const item = (resource = false) => ({
  form: 'solid',
  unit: 'item',
  resource,
  fuelEnergyMjPerUnit: null,
  sink: { kind: 'unknown' },
});
const recipe = (
  recipeId: string,
  variant: 'standard' | 'alternate',
  inputs: Record<string, number>,
  outputs: Record<string, number>,
) => {
  const amounts = (rows: Record<string, number>) =>
    Object.entries(rows).map(([itemId, amount]) => ({ itemId, amount, unit: 'item' as const }));
  return {
    recipeId,
    buildingId: 'Refinery',
    content: 'base',
    variant,
    baseCyclesPerMinute: 10,
    inputs: amounts(inputs),
    outputs: amounts(outputs),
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
    amplification: { kind: 'output', slots: 2, incrementPerSlot: 0.5, powerExponent: 2 },
    power: { kind: 'fixed', baseMw: 10, clockExponent: 1.5 },
  } satisfies Operation;
};
const loaded = {
  dataset: {
    items: {
      Oil: item(true),
      Sand: item(true),
      Plastic: item(),
      Tar: item(),
      Coke: item(),
      Dust: item(),
      Brick: item(),
    },
  },
  operations: [
    recipe('Plastic', 'standard', { Oil: 3 }, { Plastic: 2, Tar: 1 }),
    recipe('Coke', 'standard', { Tar: 2 }, { Coke: 3 }),
    recipe('Brick', 'standard', { Tar: 1, Sand: 2 }, { Brick: 1, Dust: 1 }),
    recipe('Recycle', 'alternate', { Tar: 2 }, { Plastic: 1 }),
  ],
} as unknown as Loaded;
const request: FactoryRequest = {
  targets: [{ itemId: 'Plastic', perMinute: 40 }],
  recipeIds: ['Plastic', 'Coke', 'Brick'],
  resources: ['Oil', 'Sand'].map((itemId) => ({ itemId, maxPerMinute: null, weight: 1 })),
};
function search(from: FactoryRequest, unlocked: ReadonlySet<string> | null = null): Outlet[] {
  const plan = planFactory(loaded, from, solve);
  assert.ok(plan.status === 'optimal');
  return rankOutlets(
    outletsToTry(loaded, from, plan, unlocked).flatMap((attempt) =>
      outletsFrom(plan, attempt, planFactory(loaded, attempt.request, solve)),
    ),
    'Tar',
  );
}

test('finds outlets that clear a by-product, the ones inside the plan first', () => {
  const found = search(request);
  assert.deepEqual(
    found.map(({ recipeId, makes }) => [recipeId, makes]),
    [
      ['Recycle', null],
      ['Coke', { itemId: 'Coke', perMinute: 30 }],
      ['Brick', { itemId: 'Brick', perMinute: 20 }],
    ],
  );
  assert.ok(Math.abs(found[0].usage.resources - 48) < 1e-6);
  assert.deepEqual(found[1].leaves, []);
  assert.deepEqual(
    found[2].leaves.map(({ itemId }) => itemId),
    ['Dust'],
  );
  assert.deepEqual(found[2].extraResources, ['Sand']);
});

test('offers only unlocked recipes, and adds to a target already in the plan', () => {
  const found = search(
    { ...request, targets: [...request.targets, { itemId: 'Coke', perMinute: 3 }] },
    new Set(['Plastic', 'Coke']),
  );
  assert.deepEqual(
    found.map(({ recipeId, makes }) => [recipeId, makes]),
    [['Coke', { itemId: 'Coke', perMinute: 27 }]],
  );
});

test('makes enough when the product itself creates more of the by-product', () => {
  const packed = {
    dataset: loaded.dataset,
    operations: [loaded.operations[0], recipe('Pack', 'standard', { Tar: 2, Plastic: 2 }, { Brick: 4 })],
  } as unknown as Loaded;
  const from = { ...request, recipeIds: ['Plastic', 'Pack'] };
  const plan = planFactory(packed, from, solve);
  assert.ok(plan.status === 'optimal');
  const [attempt] = outletsToTry(packed, from, plan, null);
  const first = planFactory(packed, attempt.request, solve);
  assert.deepEqual(outletsFrom(plan, attempt, first), []);
  const larger = largerAttempt(plan, attempt, from, first);
  assert.deepEqual(larger?.makes, { itemId: 'Brick', perMinute: 80 });
  assert.equal(outletsFrom(plan, larger!, planFactory(packed, larger!.request, solve)).length, 1);
});

test('has nothing to try without a by-product', () => {
  const only = {
    ...request,
    targets: [
      { itemId: 'Plastic', perMinute: 40 },
      { itemId: 'Coke', perMinute: 30 },
    ],
  };
  const plan = planFactory(loaded, only, solve);
  assert.ok(plan.status === 'optimal');
  assert.deepEqual(outletsToTry(loaded, only, plan, null), []);
});
