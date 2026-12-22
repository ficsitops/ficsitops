import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadProductionDataset } from '../../../packages/solver/src/load-dataset.ts';
import { defaultDraft, draftRequest, plannableRecipes, type Loaded } from './game-data.ts';
import { completeThroughTier, unlockChoices, unlockedParts } from './unlocks.ts';

async function load(path: string | URL): Promise<Loaded> {
  const loaded = await loadProductionDataset(JSON.parse(readFileSync(path, 'utf8')));
  assert.ok(loaded.ok);
  return loaded;
}

test('a plan uses only unlocked recipes and buildings', async () => {
  const loaded = await load(new URL('./sample/dataset.json', import.meta.url));
  const draft = { ...defaultDraft(loaded), targets: [{ key: 1, itemId: 'Desc_SynthPlate_C', rate: '1' }] };
  assert.equal(draftRequest(loaded, draft).request?.buildingIds, undefined);
  const none = draftRequest(loaded, { ...draft, completed: new Set<string>() }).request!;
  const all = draftRequest(loaded, {
    ...draft,
    completed: new Set(unlockChoices(loaded).map(({ id }) => id)),
  }).request!;
  assert.ok(none.recipeIds.length < all.recipeIds.length);
  assert.ok(
    all.recipeIds.every((id) => draft.recipeIds.has(id)),
    'recipes that are switched off stay off',
  );
});

const installed = process.env.FICSITOPS_INSTALLED_DATASET;
test('covers every recipe in the 1.2.5.3 bundle', { skip: !installed }, async () => {
  const loaded = await load(installed!);
  const choices = unlockChoices(loaded);
  const all = unlockedParts(loaded, new Set(choices.map(({ id }) => id)));
  assert.equal(all.recipes.size, plannableRecipes(loaded).length);
  assert.equal(all.buildings.size, 11);
  const at = (tier: number) => unlockedParts(loaded, completeThroughTier(choices, new Set(), tier));
  assert.deepEqual([...at(2).buildings].sort(), [
    'Build_AssemblerMk1_C',
    'Build_ConstructorMk1_C',
    'Build_SmelterMk1_C',
  ]);
  assert.ok(at(4).recipes.has('Recipe_Motor_C') && !at(2).recipes.has('Recipe_Motor_C'));
  assert.ok(!at(9).recipes.has('Recipe_Alternate_PlasticSmartPlating_C'), 'alternates need their own unlock');
  const kinds = new Map<string, number>();
  for (const { kind } of choices) kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
  console.log(
    JSON.stringify([...kinds]),
    at(9).recipes.size,
    'of',
    all.recipes.size,
    'others',
    choices
      .filter(({ kind }) => kind === 'other')
      .map(({ id }) => id)
      .join(' '),
  );
});
