import assert from 'node:assert/strict';
import test from 'node:test';
import type { Operation } from '../../../packages/solver/src/load-dataset';
import { findRecipes, groupRecipes } from './recipe-groups.ts';

const op = (recipeId: string, inputs: [string, number][], outputs: [string, number][], cycles = 10) =>
  ({
    recipeId,
    buildingId: 'Build_Constructor_C',
    baseCyclesPerMinute: cycles,
    inputs: inputs.map(([itemId, amount]) => ({ itemId, amount, unit: 'item' })),
    outputs: outputs.map(([itemId, amount]) => ({ itemId, amount, unit: 'item' })),
  }) as unknown as Operation;
const names: Record<string, string> = {
  plate: 'Iron Plate',
  ingot: 'Iron Ingot',
  rip: 'Reinforced Iron Plate',
  screw: 'Screw',
  rubber: 'Rubber',
  r_plate: 'Iron Plate',
  r_rip: 'Reinforced Iron Plate',
  r_adhered: 'Alternate: Adhered Iron Plate',
  r_bolted: 'Alternate: Bolted Iron Plate',
};
const label = (id: string) => names[id] ?? id;
const ops = [
  op(
    'r_adhered',
    [
      ['plate', 3],
      ['rubber', 1],
    ],
    [['rip', 1]],
    3.75,
  ),
  op(
    'r_rip',
    [
      ['plate', 6],
      ['screw', 12],
    ],
    [['rip', 1]],
    5,
  ),
  op('r_plate', [['ingot', 3]], [['plate', 2]], 10),
  op(
    'r_bolted',
    [
      ['plate', 18],
      ['screw', 50],
    ],
    [['rip', 3]],
    4,
  ),
];
const groups = groupRecipes(ops, new Set(['r_adhered', 'r_bolted']), label);

test('groups recipes by product, standard recipe first', () => {
  assert.deepEqual(
    groups.map(({ label }) => label),
    ['Iron Plate', 'Reinforced Iron Plate'],
  );
  assert.deepEqual(
    groups[1].recipes.map(({ id }) => id),
    ['r_rip', 'r_adhered', 'r_bolted'],
  );
});

test('files a recipe under what it is named after', () => {
  const plastic = op(
    'Plastic',
    [['oil', 3]],
    [
      ['Residue', 1],
      ['Plastic', 2],
    ],
  );
  assert.deepEqual(
    groupRecipes([plastic], new Set(), (id) => id).map(({ itemId }) => itemId),
    ['Plastic'],
  );
});

test('gives rates for one machine at 100%', () => {
  const adhered = groups[1].recipes[1];
  assert.deepEqual(adhered.inputs, [
    { itemId: 'plate', perMinute: 11.25 },
    { itemId: 'rubber', perMinute: 3.75 },
  ]);
  assert.deepEqual(adhered.outputs, [{ itemId: 'rip', perMinute: 3.75 }]);
});

test('finds recipes by product, name or ingredient', () => {
  assert.deepEqual(
    findRecipes(groups, 'reinforced', label).map(({ recipes }) => recipes.length),
    [3],
  );
  assert.deepEqual(
    findRecipes(groups, 'rubber', label).flatMap(({ recipes }) => recipes.map(({ id }) => id)),
    ['r_adhered'],
  );
  assert.deepEqual(
    findRecipes(groups, 'bolted', label).flatMap(({ recipes }) => recipes.map(({ id }) => id)),
    ['r_bolted'],
  );
  assert.equal(findRecipes(groups, '', label).length, 2);
  assert.equal(findRecipes(groups, 'nothing here', label).length, 0);
});
