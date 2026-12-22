import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadProductionDataset } from '../../../packages/solver/src/load-dataset.ts';
import type { Loaded } from './game-data.ts';
import { fromPlanFile, planFileSchema, toPlanFile } from './saved-plan.ts';

const loaded = (await loadProductionDataset(
  JSON.parse(readFileSync(new URL('./sample/dataset.json', import.meta.url), 'utf8')),
)) as Loaded;

const firstPlan = {
  format: 'ficsitops-plan',
  version: 1,
  datasetId: loaded.dataset.datasetId,
  gameVersion: loaded.dataset.game.version,
  targets: [{ itemId: 'Desc_SynthPlate_C', rate: '37.5' }],
  supplies: [],
  limits: [],
  recipeIds: ['Recipe_SynthPlate_C'],
  machines: { Recipe_SynthPlate_C: { maxClockRatio: 2 } },
};

function open(file: object) {
  const opened = fromPlanFile(loaded, planFileSchema.parse(file));
  assert.ok(opened.ok);
  const again = fromPlanFile(
    loaded,
    planFileSchema.parse(JSON.parse(JSON.stringify(toPlanFile(loaded, opened.draft)))),
  );
  assert.ok(again.ok);
  assert.deepEqual(again.draft.completed, opened.draft.completed);
  return opened.draft;
}

test('opens a plan saved before the build checklist', () => {
  const draft = open(firstPlan);
  assert.equal(draft.targets[0]?.rate, '37.5');
  assert.deepEqual(draft.machines, firstPlan.machines);
  assert.deepEqual(draft.built, {});
});

test('gives an older build count its building only when there is no doubt', () => {
  const plan = { ...firstPlan, built: { Recipe_SynthPlate_C: 2 } };
  const placed = { 'Recipe_SynthPlate_C/Build_SynthPress_C': 2 };
  assert.deepEqual(open(plan).built, placed);
  assert.deepEqual(open({ ...plan, built: placed }).built, placed);
  assert.deepEqual(open({ ...plan, datasetId: 'sha256:other' }).built, plan.built);
  const press = loaded.operations.find(({ recipeId }) => recipeId === 'Recipe_SynthPlate_C')!;
  const twoStations = { ...loaded, operations: [...loaded.operations, { ...press, buildingId: 'Build_SynthMixer_C' }] };
  const opened = fromPlanFile(twoStations, planFileSchema.parse(plan));
  assert.ok(opened.ok);
  assert.deepEqual(opened.draft.built, plan.built);
});

test('tells a plan from before the unlock filter, a filter that is off and a filter with nothing unlocked apart', () => {
  const checklistPlan = { ...firstPlan, built: {} };
  assert.equal(open(checklistPlan).completed, null);
  assert.equal(open({ ...checklistPlan, completed: null }).completed, null);
  assert.deepEqual(open({ ...checklistPlan, completed: [] }).completed, new Set());
  assert.deepEqual(
    open({ ...checklistPlan, completed: ['Schematic_StartingRecipes_C'] }).completed,
    new Set(['Schematic_StartingRecipes_C']),
  );
});

test('keeps the player’s factories, and opens older plans with none', () => {
  assert.deepEqual(open(firstPlan).factories, []);
  const factories = [{ name: 'Plates', recipes: ['Recipe_SynthPlate_C'] }];
  assert.deepEqual(open({ ...firstPlan, factories }).factories, factories);
  assert.throws(() => planFileSchema.parse({ ...firstPlan, factories: [{ name: 'x'.repeat(81), recipes: [] }] }));
});

test('keeps the Power Shards and Somersloops the player has, and opens older plans with no limit', () => {
  assert.deepEqual(open(firstPlan).have, { shards: null, somersloops: null });
  const have = { shards: 12, somersloops: null };
  assert.deepEqual(open({ ...firstPlan, have }).have, have);
  assert.throws(() => planFileSchema.parse({ ...firstPlan, have: { shards: -1, somersloops: null } }));
  assert.throws(() => planFileSchema.parse({ ...firstPlan, have: { shards: 1.5, somersloops: null } }));
});

test("keeps the generators' clocks, and opens older plans at 100%", () => {
  const power = { buildingId: 'Build_SynthBurner_C', fuelItemId: 'Desc_SynthMash_C' };
  assert.equal(open({ ...firstPlan, power }).power?.clock, undefined);
  const clocked = { ...power, clock: 2.5, also: [{ ...power, generators: 3, clock: 1.5 }] };
  assert.deepEqual(open({ ...firstPlan, power: clocked }).power, clocked);
  assert.throws(() => planFileSchema.parse({ ...firstPlan, power: { ...power, clock: 3 } }));
});
