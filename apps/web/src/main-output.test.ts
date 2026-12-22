import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Operation } from '../../../packages/solver/src/load-dataset.ts';
import { mainOutput } from './main-output.ts';

const made = (recipeId: string, ...outputs: [string, number, 'item' | 'm3'][]) =>
  ({ recipeId, outputs: outputs.map(([itemId, amount, unit]) => ({ itemId, amount, unit })) }) as Pick<
    Operation,
    'recipeId' | 'outputs'
  >;
const label = (id: string) => id;

test('a recipe belongs to the product it is named after, not to its by-product', () => {
  assert.equal(mainOutput(made('Plastic', ['Heavy Oil Residue', 1, 'm3'], ['Plastic', 2, 'item']), label), 'Plastic');
  assert.equal(
    mainOutput(made('Alternate: Nitro Rocket Fuel', ['Fuel', 9, 'm3'], ['Rocket Fuel', 6, 'm3']), label),
    'Rocket Fuel',
  );
});

test('without a name to go by, the larger output wins, then the fluid', () => {
  assert.equal(mainOutput(made('Dark-Ion', ['Coal', 2, 'item'], ['Ionized Fuel', 10, 'm3']), label), 'Ionized Fuel');
  assert.equal(
    mainOutput(made('Unpackage Oil', ['Empty Canister', 2, 'item'], ['Crude Oil', 2, 'm3']), label),
    'Crude Oil',
  );
  assert.equal(mainOutput(made('Nothing'), label), undefined);
});
