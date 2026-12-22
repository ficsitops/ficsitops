import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shipments } from './ship.ts';

test('counts the vehicles for a rate and a round trip', () => {
  const ore = Object.fromEntries(shipments(480, 4, { fluid: false, stackSize: 100 }).map((row) => [row.name, row]));
  assert.deepEqual(ore['Freight Car'], { name: 'Freight Car', perTrip: 3200, perVehicle: 800, vehicles: 1 });
  assert.deepEqual([ore.Drone.perTrip, ore.Drone.vehicles], [900, 3]);
  assert.deepEqual([ore.Truck.perTrip, ore.Tractor.vehicles], [4800, 1]);
  assert.equal(ore['Fluid Truck'], undefined);
  assert.deepEqual(
    shipments(600, 10, { fluid: true }).map(({ name, vehicles }) => [name, vehicles]),
    [
      ['Freight Car', 3],
      ['Fluid Truck', 2],
    ],
  );
  assert.deepEqual(shipments(600, 0, { fluid: true }), []);
  assert.deepEqual(shipments(60, 4, { fluid: false }), []);
});
