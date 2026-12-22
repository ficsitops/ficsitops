import assert from 'node:assert/strict';
import { test } from 'node:test';
import { explorationCoupons } from './exploration-sink.ts';

test('pays DNA track coupons three at a time, each three costing 1,000 points more', () => {
  assert.equal(explorationCoupons(999), 0);
  assert.equal(explorationCoupons(3000), 3);
  assert.equal(explorationCoupons(4999), 3);
  assert.equal(explorationCoupons(5000), 4);
  assert.equal(explorationCoupons(18_000), 9);
});
