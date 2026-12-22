import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadProductionDataset } from '../src/load-dataset.ts';
import { scheduleExtractors, scheduleGenerators, scheduleWell } from '../src/supply-machines.ts';

type Loaded = Extract<Awaited<ReturnType<typeof loadProductionDataset>>, { ok: true }>;
function near(actual: number | undefined, expected: number, message?: string) {
  assert.ok(
    typeof actual === 'number' && Math.abs(actual - expected) <= 1e-6 * Math.max(1, Math.abs(expected)),
    `${message ?? 'value'}: expected ${expected}, got ${actual}`,
  );
}
function ok<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  assert.ok(result.ok, JSON.stringify(result));
  return result as Extract<T, { ok: true }>;
}
const code = (result: { ok: true } | { ok: false; code: string }) => (result.ok ? 'ok' : result.code);

const building = (baseMw: number) => ({
  availability: { kind: 'unknown' },
  amplification: { kind: 'none' },
  activePower: { kind: 'fixed', baseMw, clockExponent: 1.5 },
  clock: {
    kind: 'adjustable',
    ratio: { min: 0.01, max: 2.5 },
    withoutShardsMax: 1,
    incrementPerShard: 0.5,
    maxShards: 3,
  },
});
const purityMultiplier = { impure: 0.5, normal: 1, pure: 2 };
const data = {
  dataset: {
    buildings: {
      Miner: building(6),
      Pump: building(9),
      Pressurizer: building(70),
      Reactor: building(0),
      Satellite: { ...building(0), clock: { kind: 'unknown' } },
    },
  },
  extractionSources: [
    {
      buildingId: 'Miner',
      clockOwner: 'Miner',
      itemId: 'Ore',
      unit: 'item',
      placement: 'node',
      outputPerCycle: 2,
      cycleSeconds: 3,
      purityMultiplier,
    },
    {
      buildingId: 'Pump',
      clockOwner: 'Pump',
      itemId: 'Brine',
      unit: 'm3',
      placement: 'waterBody',
      outputPerCycle: 1.5,
      cycleSeconds: 1,
      purityMultiplier: null,
    },
    {
      buildingId: 'Satellite',
      clockOwner: 'Pressurizer',
      itemId: 'Brine',
      unit: 'm3',
      placement: 'wellSatellite',
      outputPerCycle: 0.5,
      cycleSeconds: 1,
      purityMultiplier,
    },
  ],
  powerSources: [
    {
      kind: 'fuel',
      buildingId: 'Reactor',
      basePowerMw: 120,
      dispatch: 'nameplate',
      fuelModes: [
        {
          fuelItemId: 'Rod',
          energyMjPerUnit: 800,
          baseFuelPerMinute: 9,
          supplementalPerMinuteAtBase: [{ itemId: 'Brine', amount: 36 }],
          outputsPerFuelUnit: [{ itemId: 'Slag', amount: 4 }],
        },
      ],
    },
    { kind: 'unsupported', buildingId: 'Vent', diagnosticCode: 'x' },
  ],
} as unknown as Loaded;

test('schedules miners and pumps by purity', () => {
  const miner = { buildingId: 'Miner', itemId: 'Ore', perMinute: 100 };
  const normal = ok(scheduleExtractors(data, { ...miner, purity: 'normal' })).row;
  assert.equal(normal.machines, 3);
  near(normal.clockRatio, 100 / 120);
  near(normal.power?.averageMw ?? undefined, 3 * 6 * (100 / 120) ** 1.5);
  assert.equal(ok(scheduleExtractors(data, { ...miner, purity: 'pure' })).row.machines, 2);
  assert.equal(ok(scheduleExtractors(data, { ...miner, purity: 'impure' })).row.machines, 5);
  const fast = ok(scheduleExtractors(data, { ...miner, purity: 'normal', maxClockRatio: 2.5 })).row;
  assert.deepEqual([fast.machines, fast.clockRatio, fast.shards], [1, 2.5, 3]);
  assert.equal(ok(scheduleExtractors(data, { buildingId: 'Pump', itemId: 'Brine', perMinute: 180 })).row.machines, 2);
  assert.deepEqual(
    [
      code(scheduleExtractors(data, miner)),
      code(scheduleExtractors(data, { buildingId: 'Pump', itemId: 'Brine', perMinute: 1, purity: 'pure' })),
      code(scheduleExtractors(data, { ...miner, itemId: 'Brine', purity: 'pure' })),
      code(scheduleExtractors(data, { buildingId: 'Satellite', itemId: 'Brine', perMinute: 1, purity: 'pure' })),
      code(scheduleExtractors(data, { ...miner, purity: 'pure', perMinute: 0 })),
      code(scheduleExtractors(data, { ...miner, purity: 'pure', maxClockRatio: 9 })),
    ],
    [
      'extraction.purity',
      'extraction.purity',
      'extraction.unknown',
      'extraction.unknown',
      'rate.invalid',
      'clock.range',
    ],
  );
});

test('counts pressurizer power once and reports a well that falls short', () => {
  const well = { itemId: 'Brine', satellites: ['impure', 'normal', 'pure'] as const };
  const half = ok(scheduleWell(data, { ...well, perMinute: 52.5 })).row;
  assert.deepEqual([half.buildingId, half.machines, half.satellites, half.clockRatio], ['Pressurizer', 1, 3, 0.5]);
  near(half.power?.averageMw ?? undefined, 70 * 0.5 ** 1.5);
  assert.deepEqual(scheduleWell(data, { ...well, perMinute: 150 }), {
    ok: false,
    code: 'extraction.short',
    achievablePerMinute: 105,
  });
  assert.equal(ok(scheduleWell(data, { ...well, perMinute: 150, maxClockRatio: 2.5 })).row.shards, 1);
  assert.equal(code(scheduleWell(data, { ...well, satellites: [], perMinute: 1 })), 'extraction.unknown');
});

test('schedules generators with fuel, water and waste', () => {
  const reactor = { buildingId: 'Reactor', fuelItemId: 'Rod' };
  const pair = ok(scheduleGenerators(data, { ...reactor, requiredMw: 180 })).row;
  assert.deepEqual([pair.machines, pair.clockRatio, pair.generatedMw], [2, 0.75, 180]);
  assert.deepEqual(pair.consumed, [
    { itemId: 'Rod', perMinute: 13.5 },
    { itemId: 'Brine', perMinute: 54 },
  ]);
  assert.deepEqual(pair.produced, [{ itemId: 'Slag', perMinute: 54 }]);
  assert.deepEqual(
    [
      code(scheduleGenerators(data, { ...reactor, fuelItemId: 'Ore', requiredMw: 1 })),
      code(scheduleGenerators(data, { ...reactor, buildingId: 'Vent', requiredMw: 1 })),
      code(scheduleGenerators(data, { ...reactor, requiredMw: 0 })),
    ],
    ['generator.fuel', 'generator.unknown', 'rate.invalid'],
  );
});

const installedPath = process.env.FICSITOPS_INSTALLED_DATASET;
test('matches documented 1.2.5.3 extraction and power', { skip: !installedPath }, async () => {
  const real = ok(await loadProductionDataset(JSON.parse(readFileSync(installedPath!, 'utf8'))));
  const miner = ok(
    scheduleExtractors(real, {
      buildingId: 'Build_MinerMk3_C',
      itemId: 'Desc_OreIron_C',
      purity: 'pure',
      perMinute: 1200,
      maxClockRatio: 2.5,
    }),
  ).row;
  assert.deepEqual([miner.machines, miner.clockRatio, miner.shards], [1, 2.5, 3]);
  near(miner.power?.averageMw ?? undefined, 45 * 2.5 ** 1.321929);
  const oil = ok(
    scheduleWell(real, { itemId: 'Desc_NitrogenGas_C', satellites: ['pure', 'normal'], perMinute: 180 }),
  ).row;
  assert.deepEqual([oil.buildingId, oil.clockRatio, oil.power?.averageMw], ['Build_FrackingSmasher_C', 1, 150]);
  const nuclear = ok(
    scheduleGenerators(real, {
      buildingId: 'Build_GeneratorNuclear_C',
      fuelItemId: 'Desc_NuclearFuelRod_C',
      requiredMw: 2500,
    }),
  ).row;
  near(nuclear.consumed[0].perMinute, 0.2);
  near(nuclear.consumed[1].perMinute, 240);
  near(nuclear.produced[0].perMinute, 10);
  const coal = ok(
    scheduleGenerators(real, { buildingId: 'Build_GeneratorCoal_C', fuelItemId: 'Desc_Coal_C', requiredMw: 600 }),
  ).row;
  assert.deepEqual([coal.machines, coal.consumed.map(({ perMinute }) => perMinute)], [8, [120, 360]]);
});
