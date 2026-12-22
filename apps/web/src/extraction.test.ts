import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractionRows, withExtraction } from './extraction.ts';

const ore = {
  itemId: 'Ore',
  buildingId: 'Miner',
  perExtractor: 240,
  mw: 45,
  clock: 1.5,
  shards: 1,
  purity: 'normal' as const,
};
const rows = extractionRows(
  [
    { itemId: 'Ore', perMinute: 480.0000001 },
    { itemId: 'Gas', perMinute: 60 },
    { itemId: 'Ore', perMinute: 0 },
  ],
  new Map([['Ore', ore]]),
  2,
);

test('turns each mined resource into extractors to build', () => {
  assert.equal(rows.length, 1);
  assert.equal(rows[0].machines, 2);
  assert.equal(rows[0].shards, 2);
  assert.deepEqual(rows[0].power, { minMw: 180, maxMw: 180, averageMw: 180 });
});

test('adds extractors to the totals and keeps an unknown average unknown', () => {
  const totals = { machines: 10, shards: 1, maxMw: 100, averageMw: 80 };
  assert.deepEqual(withExtraction(totals, rows), {
    machines: 12,
    extractors: 2,
    shards: 3,
    maxMw: 280,
    averageMw: 260,
    extractionMw: 180,
  });
  assert.equal(withExtraction({ ...totals, averageMw: null }, rows).averageMw, null);
});
