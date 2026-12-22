import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pumpsFor, PUMPS } from './head-lift.ts';

test('counts the pumps for a climb, each standing within the reach of the last', () => {
  const [mk1, mk2] = PUMPS.map(({ liftM }) => liftM);
  assert.equal(pumpsFor(10, mk1), 0);
  assert.equal(pumpsFor(0, mk1), 0);
  assert.equal(pumpsFor(30, mk1), 1);
  assert.equal(pumpsFor(31, mk1), 2);
  assert.deepEqual([pumpsFor(100, mk1), pumpsFor(100, mk2)], [5, 2]);
});
