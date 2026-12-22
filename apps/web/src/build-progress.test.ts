import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MachineRow } from '../../../packages/solver/src/schedule-machines.ts';
import { buildProgress, remainingMaterials, unplacedCounts, withBuilt, type Built } from './build-progress.ts';
import type { Loaded } from './game-data.ts';

const row = (recipeId: string, buildingId: string, machines: number) =>
  ({ recipeId, buildingId, machines }) as MachineRow;
const rows = [row('Plate', 'Press', 3), row('Gear', 'Press', 2), row('Mash', 'Mixer', 1), row('Glow', 'Lamp', 1)];
const bill = (...amounts: [string, number][]) => ({
  recipeId: 'x',
  outputCount: 1,
  costs: amounts.map(([itemId, amount]) => ({ itemId, amount })),
});
const dataset = {
  buildings: {
    Press: { construction: [bill(['Rod', 5], ['Plate', 2])] },
    Mixer: { construction: [] },
    Lamp: { construction: [bill(['Rod', 1]), bill(['Gear', 1])] },
  },
} as unknown as Loaded['dataset'];

test('counts finished rows and built machines separately', () => {
  assert.deepEqual(buildProgress(rows, { 'Plate/Press': 3, 'Gear/Press': 1, 'Old/Press': 4 }), {
    rows: 4,
    finishedRows: 1,
    machines: 7,
    builtMachines: 4,
  });
  assert.equal(buildProgress(rows, { 'Plate/Press': 9 }).builtMachines, 3);
});

test('adds up materials for what is left and names buildings without one clear cost', () => {
  const { items, unknown } = remainingMaterials(rows, { 'Plate/Press': 3, 'Gear/Press': 1 }, dataset);
  assert.deepEqual(items, [
    { itemId: 'Rod', amount: 5 },
    { itemId: 'Plate', amount: 2 },
  ]);
  assert.deepEqual(unknown, ['Mixer', 'Lamp']);
  const pairs = {
    buildings: { Press: { construction: [{ ...bill(['Rod', 5]), outputCount: 2 }] } },
  } as unknown as Loaded['dataset'];
  assert.deepEqual(remainingMaterials([row('Plate', 'Press', 3)], {}, pairs).items, [{ itemId: 'Rod', amount: 10 }]);
  assert.deepEqual(
    remainingMaterials(rows, { 'Plate/Press': 9, 'Gear/Press': 2, 'Mash/Mixer': 1, 'Glow/Lamp': 1 }, dataset),
    { items: [], unknown: [] },
  );
});

test('machines count only for the building they were built as', () => {
  const press = [row('Plate', 'Press', 3)];
  for (const built of [{ 'Plate/Lamp': 3 }, { Plate: 3 }] as Built[]) {
    assert.equal(buildProgress(press, built).builtMachines, 0);
    assert.deepEqual(remainingMaterials(press, built, dataset).items, [
      { itemId: 'Rod', amount: 15 },
      { itemId: 'Plate', amount: 6 },
    ]);
  }
  assert.deepEqual(unplacedCounts({ 'Plate/Lamp': 3, Plate: 3, Gear: 0 }), [['Plate', 3]]);
  assert.deepEqual(withBuilt({ 'Plate/Lamp': 3, Plate: 3, Gear: 1 }, press[0], 2), {
    'Plate/Lamp': 3,
    Gear: 1,
    'Plate/Press': 2,
  });
});
