import assert from 'node:assert/strict';
import { test } from 'node:test';
import { byMachine, machineKey } from './machines.ts';

test('groups rows by machine in building order, busiest recipe first', () => {
  const rows = [
    { recipeId: 'Screw', buildingId: 'Build_ConstructorMk1_C', machines: 3 },
    { recipeId: 'Odd', buildingId: 'Build_Mystery_C', machines: 1 },
    { recipeId: 'Ingot', buildingId: 'Build_SmelterMk1_C', machines: 2 },
    { recipeId: 'Plate', buildingId: 'Build_ConstructorMk1_C', machines: 5 },
  ];
  const groups = byMachine(rows, (row) => row.machines - 0.25);
  assert.deepEqual(
    groups.map(({ buildingId, machines, exact }) => [buildingId, machines, exact]),
    [
      ['Build_SmelterMk1_C', 2, 1.75],
      ['Build_ConstructorMk1_C', 8, 7.5],
      ['Build_Mystery_C', 1, 0.75],
    ],
  );
  assert.deepEqual(
    groups[1].rows.map(({ recipeId }) => recipeId),
    ['Plate', 'Screw'],
  );
  assert.equal(machineKey('Build_Mystery_C'), 'other');
});
