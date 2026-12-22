import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadProductionDataset } from '../../../packages/solver/src/load-dataset.ts';
import type { Loaded } from './game-data.ts';
import { gameGoals, goalBill, type Goal } from './game-goals.ts';

const schematic = (over: object) => ({
  kind: 'milestone',
  tier: 1,
  costs: [],
  unresolvedCosts: [],
  prerequisites: { kind: 'all', conditions: [] },
  ...over,
});
const cost = (itemId: string, amount: number) => ({ itemId, amount });

test('lists goals with prices and adds up whole tiers', () => {
  const goals = gameGoals({
    dataset: {
      schematics: {
        A: schematic({ costs: [cost('Rod', 10)] }),
        B: schematic({ costs: [cost('Rod', 5), cost('Wire', 2)], unresolvedCosts: [{ classId: 'X', amount: 1 }] }),
        Free: schematic({}),
        Alone: schematic({ tier: 2, costs: [cost('Rod', 1)] }),
        Shop: schematic({ kind: 'shop', costs: [cost('Rod', 1)] }),
        Study: schematic({ kind: 'mam', tier: null, costs: [cost('Leaf', 3)] }),
        Winter: schematic({
          kind: 'mam',
          tier: null,
          costs: [cost('Rod', 3)],
          prerequisites: { kind: 'all', conditions: [{ kind: 'unknown', diagnosticCode: 'schematic.event' }] },
        }),
      },
      buildings: {
        Press: { construction: [{ recipeId: 'R', outputCount: 2, costs: [cost('Rod', 5)] }] },
        Belt: { construction: [] },
        Either: {
          construction: [
            { recipeId: 'R', outputCount: 1, costs: [cost('Rod', 5)] },
            { recipeId: 'S', outputCount: 1, costs: [cost('Wire', 5)] },
          ],
        },
      },
    },
  } as unknown as Loaded);
  assert.deepEqual(
    goals.map(({ id }) => id),
    ['A', 'B', 'Alone', 'Study', 'tier:1', 'Press'],
  );
  const tier = goals.find(({ id }) => id === 'tier:1')!;
  assert.deepEqual([tier.costs, tier.missing], [[cost('Rod', 15), cost('Wire', 2)], 1]);
  const shop = gameGoals({
    dataset: {
      items: {},
      schematics: {
        Fuel: {
          kind: 'mam',
          tier: null,
          costs: [cost('Rod', 1)],
          unresolvedCosts: [
            { classId: 'Desc_HardDrive_C', amount: 1 },
            { classId: 'Desc_Odd_C', amount: null },
          ],
          prerequisites: { kind: 'all', conditions: [] },
        },
      },
      buildings: {},
    },
  } as unknown as Loaded)[0];
  assert.deepEqual([shop.costs, shop.missing], [[cost('Rod', 1), cost('Desc_HardDrive_C', 1)], 1]);
  assert.deepEqual(goalBill(shop, 1, new Set(['Rod'])).bring, [{ itemId: 'Desc_HardDrive_C', count: 1 }]);
  const press = goals.find(({ id }) => id === 'Press')!;
  assert.deepEqual(goalBill(press, 3, new Set(['Rod'])), { make: [{ itemId: 'Rod', count: 8 }], bring: [] });
  assert.deepEqual(
    goalBill(
      goals.find(({ id }) => id === 'Study')!,
      1,
      new Set(['Rod']),
    ),
    { make: [], bring: [{ itemId: 'Leaf', count: 3 }] },
  );
});

const installed = process.env.FICSITOPS_INSTALLED_DATASET;
test('covers the 1.2.5.3 milestones, research and buildings', { skip: !installed }, async () => {
  const loaded = await loadProductionDataset(JSON.parse(readFileSync(installed!, 'utf8')));
  assert.ok(loaded.ok);
  const goals = gameGoals(loaded);
  const of = (test: (goal: Goal) => boolean) => goals.filter(test).length;
  assert.deepEqual([of(({ kind, whole }) => kind === 'milestone' && !whole), of(({ whole }) => whole)], [48, 10]);
  assert.ok(goals.every(({ id }) => !id.includes('XMas')));
  assert.equal(
    goals.find(({ id }) => id === 'tier:9')!.costs.find(({ itemId }) => itemId === 'Desc_IronPlate_C')?.amount,
    10000,
  );
  assert.ok(of(({ kind }) => kind === 'research') > 80);
  assert.ok(of(({ kind }) => kind === 'building') >= 20);
});
