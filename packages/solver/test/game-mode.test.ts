import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { applyGameMode } from '../src/game-mode.ts';
import { loadProductionDataset } from '../src/load-dataset.ts';

const installed = process.env.FICSITOPS_INSTALLED_DATASET;

test('the game mode scales recipe parts and power, as the game rounds them', { skip: !installed }, async () => {
  const loaded = await loadProductionDataset(JSON.parse(readFileSync(installed!, 'utf8')));
  assert.ok(loaded.ok);
  const find = (from: typeof loaded, recipeId: string) =>
    from.operations.find((operation) => operation.recipeId === recipeId)!;
  assert.equal(applyGameMode(loaded, {}), loaded);
  const costly = applyGameMode(loaded, { partsCost: 1.5, power: 2 });
  assert.deepEqual(
    find(costly, 'Recipe_IronPlate_C').inputs.map(({ amount }) => amount),
    [5],
  );
  assert.deepEqual(find(costly, 'Recipe_IronPlate_C').outputs, find(loaded, 'Recipe_IronPlate_C').outputs);
  assert.deepEqual(find(costly, 'Recipe_PackagedWater_C').inputs, find(loaded, 'Recipe_PackagedWater_C').inputs);
  const power = find(costly, 'Recipe_IronPlate_C').power;
  assert.ok(power.kind === 'fixed' && power.baseMw === 8);
  assert.deepEqual(
    find(applyGameMode(loaded, { partsCost: 0.25 }), 'Recipe_IngotIron_C').inputs.map(({ amount }) => amount),
    [1],
  );
});
