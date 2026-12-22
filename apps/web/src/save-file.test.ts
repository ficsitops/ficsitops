import assert from 'node:assert/strict';
import test from 'node:test';
import { readSave } from './save-file.ts';
import { int64, list, save } from '../test/save-fixture.ts';

const body = Buffer.concat([
  int64(123),
  Buffer.from('padding'),
  list('mPurchasedSchematics', [
    '/Game/FactoryGame/Schematics/Progression/Schematic_1-1.Schematic_1-1_C',
    '/Game/FactoryGame/Schematics/Alternate/Schematic_Alternate_Wire_1.Schematic_Alternate_Wire_1_C',
  ]),
  Buffer.from('more'),
  list('mAvailableRecipes', [
    '/Game/FactoryGame/Recipes/Constructor/Recipe_IronPlate.Recipe_IronPlate_C',
    '/Game/FactoryGame/Recipes/AlternateRecipes/Recipe_Alternate_Wire_1.Recipe_Alternate_Wire_1_C',
  ]),
]);

test('reads the session, play time and both unlock lists', async () => {
  assert.deepEqual(await readSave(save({ body })), {
    session: 'My world',
    saveVersion: 52,
    build: 463028,
    playSeconds: 3600,
    schematics: ['Schematic_1-1_C', 'Schematic_Alternate_Wire_1_C'],
    recipes: ['Recipe_IronPlate_C', 'Recipe_Alternate_Wire_1_C'],
  });
});

test('explains what it cannot read', async () => {
  await assert.rejects(
    readSave(new TextEncoder().encode('{"format":"ficsitops-plan"}')),
    /does not look like a Satisfactory save/,
  );
  await assert.rejects(readSave(save({ saveVersion: 40, body })), /before Satisfactory 1\.0/);
  await assert.rejects(readSave(save({ body: Buffer.from('nothing here') })), /No unlocks were found/);
  const whole = save({ body });
  await assert.rejects(readSave(whole.subarray(0, whole.length - 20)), /ends early/);
});
