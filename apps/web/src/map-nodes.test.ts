import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { loadProductionDataset } from '../../../packages/solver/src/load-dataset.ts';
import type { Loaded } from './game-data.ts';
import { capByItem, miningEstimates, nodeCaps } from './map-nodes.ts';
import { completeThroughTier, unlockChoices } from './unlocks.ts';

const adjustable = {
  kind: 'adjustable',
  ratio: { min: 0.01, max: 2.5 },
  withoutShardsMax: 1,
  incrementPerShard: 0.5,
  maxShards: 3,
};
const purity = { impure: 0.5, normal: 1, pure: 2 };
const loaded = {
  dataset: {
    items: { Desc_OreIron_C: { unit: 'item' }, Desc_LiquidOil_C: { unit: 'm3' } },
    buildings: {
      Slow: { clock: adjustable },
      Fast: { clock: adjustable },
      Pump: { clock: adjustable },
      Well: { clock: { kind: 'unknown' } },
      Smasher: { clock: adjustable },
    },
    schematics: {},
    transport: [
      { buildingId: 'Belt1', kind: 'belt', nominalItemsPerMinute: 60 },
      { buildingId: 'Belt6', kind: 'belt', nominalItemsPerMinute: 1200 },
      { buildingId: 'Pipe', kind: 'pipe', nominalM3PerMinute: 600 },
    ],
  },
  extractionSources: [
    {
      buildingId: 'Slow',
      itemId: 'Desc_OreIron_C',
      placement: 'node',
      baseOutputPerMinute: 60,
      purityMultiplier: purity,
    },
    {
      buildingId: 'Fast',
      itemId: 'Desc_OreIron_C',
      placement: 'node',
      baseOutputPerMinute: 240,
      purityMultiplier: purity,
    },
    {
      buildingId: 'Pump',
      itemId: 'Desc_LiquidOil_C',
      placement: 'node',
      baseOutputPerMinute: 120,
      purityMultiplier: purity,
    },
    {
      buildingId: 'Well',
      clockOwner: 'Smasher',
      itemId: 'Desc_LiquidOil_C',
      placement: 'wellSatellite',
      baseOutputPerMinute: 60,
      purityMultiplier: purity,
    },
  ],
} as unknown as Loaded;

test('leaves resources alone when nodes are off', () => {
  assert.deepEqual(nodeCaps(loaded, null, { mode: 'off', mine: {} }), []);
});

test('caps each node at the fastest extractor and clock, and at what a belt or pipe carries', () => {
  const iron = nodeCaps(loaded, null, {
    mode: 'mine',
    mine: { 'Desc_OreIron_C/node': { impure: 1, normal: 2, pure: 1 } },
  }).find(({ itemId }) => itemId === 'Desc_OreIron_C')!;
  assert.equal(iron.extractor, 'Fast');
  assert.equal(iron.clock, 2.5);
  assert.deepEqual(iron.perNode, { impure: 300, normal: 600, pure: 1200 });
  assert.equal(iron.perMinute, 300 + 2 * 600 + 1200);
});

test('adds oil from nodes and from wells, whose pressurizer sets the clock', () => {
  const caps = nodeCaps(loaded, null, {
    mode: 'mine',
    mine: {
      'Desc_LiquidOil_C/node': { impure: 0, normal: 0, pure: 1 },
      'Desc_LiquidOil_C/wellSatellite': { impure: 0, normal: 2, pure: 0 },
    },
  });
  assert.equal(capByItem(caps).get('Desc_LiquidOil_C'), 600 + 2 * 150);
  assert.equal(caps.find(({ placement }) => placement === 'wellSatellite')!.clock, 2.5);
});

test('counts every node of the default world', () => {
  const iron = nodeCaps(loaded, null, { mode: 'world', mine: {} }).find(({ itemId }) => itemId === 'Desc_OreIron_C')!;
  assert.deepEqual(iron.count, { impure: 39, normal: 42, pure: 46 });
  assert.equal(iron.perMinute, 39 * 300 + 42 * 600 + 46 * 1200);
});

const installed = process.env.FICSITOPS_INSTALLED_DATASET;
test('follows the 1.2.5.3 miners, belts and Power Shards', { skip: !installed }, async () => {
  const real = (await loadProductionDataset(JSON.parse(readFileSync(installed!, 'utf8')))) as Loaded;
  assert.equal(capByItem(nodeCaps(real, null, { mode: 'world', mine: {} })).get('Desc_OreIron_C'), 92100);
  const pure = { 'Desc_OreIron_C/node': { impure: 0, normal: 0, pure: 1 } };
  const at = (tier: number) =>
    nodeCaps(real, completeThroughTier(unlockChoices(real), new Set(), tier), { mode: 'mine', mine: pure }).find(
      ({ itemId }) => itemId === 'Desc_OreIron_C',
    )!;
  assert.deepEqual([at(0).extractor, at(0).perMinute], ['Build_MinerMk1_C', 60]);
  assert.deepEqual([at(2).extractor, at(2).perMinute], ['Build_MinerMk1_C', 120]);
  assert.deepEqual([at(4).extractor, at(4).perMinute], ['Build_MinerMk2_C', 240]);
  assert.deepEqual([at(9).extractor, at(9).clock, at(9).perMinute], ['Build_MinerMk3_C', 1, 480]);
});

test(
  'counts a pressurizer for each average well of a resource that only wells give',
  { skip: !installed },
  async () => {
    const real = (await loadProductionDataset(JSON.parse(readFileSync(installed!, 'utf8')))) as Loaded;
    const estimates = miningEstimates(real, null);
    assert.deepEqual(
      estimates.find(({ itemId }) => itemId === 'Desc_NitrogenGas_C'),
      { itemId: 'Desc_NitrogenGas_C', buildingId: 'Build_FrackingSmasher_C', perExtractor: 800, mw: 150 },
    );
    assert.equal(estimates.find(({ itemId }) => itemId === 'Desc_LiquidOil_C')?.buildingId, 'Build_OilPump_C');
  },
);
