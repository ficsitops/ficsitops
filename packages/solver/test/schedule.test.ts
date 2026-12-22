import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import loadHighs from 'highs';
import { highsSolver } from '../src/linear-program.ts';
import { loadProductionDataset, type Operation } from '../src/load-dataset.ts';
import {
  amplifyOperation,
  scheduleMachines,
  totalSchedule,
  type MachineRow,
  type MachineSettings,
} from '../src/schedule-machines.ts';
import { solvePlan } from '../src/solve-plan.ts';

function near(actual: number | null | undefined, expected: number, message?: string) {
  assert.ok(
    typeof actual === 'number' && Math.abs(actual - expected) <= 1e-5 * Math.max(1, Math.abs(expected)),
    `${message ?? 'value'}: expected ${expected}, got ${actual}`,
  );
}
const press: Operation = {
  recipeId: 'Plate',
  buildingId: 'Press',
  content: 'base',
  variant: 'standard',
  recipeAvailability: { kind: 'always' },
  buildingAvailability: { kind: 'always' },
  baseCyclesPerMinute: 10,
  inputs: [{ itemId: 'Ore', amount: 3, unit: 'item' }],
  outputs: [{ itemId: 'Plate', amount: 2, unit: 'item' }],
  requiresCapacityBound: false,
  clock: {
    kind: 'adjustable',
    ratio: { min: 0.01, max: 2.5 },
    withoutShardsMax: 1,
    incrementPerShard: 0.5,
    maxShards: 3,
  },
  amplification: { kind: 'output', slots: 2, incrementPerSlot: 0.5, powerExponent: 2 },
  power: { kind: 'fixed', baseMw: 10, clockExponent: 1.5 },
};
function row(cycles: number, settings?: MachineSettings, operation = press): MachineRow {
  const result = scheduleMachines(operation, cycles, settings);
  assert.ok(result.ok, JSON.stringify(result));
  return result.row;
}
const code = (cycles: number, settings?: MachineSettings, operation = press) => {
  const result = scheduleMachines(operation, cycles, settings);
  return result.ok ? 'ok' : result.code;
};

test('rounds up to whole machines at one shared clock', () => {
  const three = row(25);
  assert.deepEqual([three.machines, three.utilization, three.shards], [3, 1, 0]);
  near(three.clockRatio, 25 / 30);
  near(three.power?.averageMw, 3 * 10 * (25 / 30) ** 1.5);
  assert.ok(three.power!.averageMw! < 2 * 10 + 10 * 0.5 ** 1.5);
  assert.equal(row(20).machines, 2);
  assert.equal(row(20 * (1 + 1e-13)).machines, 2, 'floating-point error');
  for (const cycles of [20.000001, 20 * (1 + 1e-10)]) assert.equal(row(cycles).machines, 3);
  for (const cycles of [0.3, 19.999999, 20.000005, 1e6 + 1e-4]) {
    const { machines, clockRatio } = row(cycles);
    assert.ok(clockRatio <= 1 && machines * clockRatio * 10 >= cycles * (1 - 1e-12), `${cycles} is supplied in full`);
  }
  assert.equal(row(20.1).machines, 3);
});

test('runs full machines and one final machine when asked', () => {
  const split = (cycles: number, settings?: MachineSettings, operation = press) => {
    const result = scheduleMachines(operation, cycles, settings, 'final');
    assert.ok(result.ok);
    return result.row;
  };
  const many = split(336);
  assert.deepEqual([many.machines, many.clockRatio, many.utilization, many.final?.utilization], [34, 1, 1, 1]);
  near(many.final?.clockRatio, 0.6);
  near(many.power?.averageMw, 33 * 10 + 10 * 0.6 ** 1.5);
  for (const cycles of [20, 6, 20 * (1 + 1e-13), 20 * (1 - 1e-13)])
    assert.equal(split(cycles).final, null, `${cycles}`);
  assert.deepEqual({ ...split(6) }, row(6));
  const fast = split(60, { maxClockRatio: 2.5, somersloops: 1 });
  assert.deepEqual([fast.machines, fast.clockRatio, fast.shards, fast.somersloops], [3, 2.5, 6, 3]);
  near(fast.final?.clockRatio, 1);
  const tiny = split(20.05);
  assert.deepEqual([tiny.machines, tiny.final?.clockRatio], [3, 0.01]);
  near(tiny.final?.utilization, 0.5);
  const fixed = split(15, {}, { ...press, clock: { kind: 'fixed', ratio: 1 } });
  assert.deepEqual([fixed.machines, fixed.final], [2, { clockRatio: 1, utilization: 0.5 }]);
  for (const cycles of [0.3, 11, 25, 99.9, 1234.5]) {
    const { machines, clockRatio, final } = split(cycles);
    assert.equal(machines, row(cycles).machines, 'both modes need the same machines');
    if (final) near(((machines - 1) * clockRatio + final.clockRatio * final.utilization) * 10, cycles);
    assert.ok(
      split(cycles).power!.averageMw! >= row(cycles).power!.averageMw! * (1 - 1e-12),
      'sharing never uses more power',
    );
  }
});

test('uses Power Shards and Somersloops when asked', () => {
  const fast = row(50, { maxClockRatio: 2.5, somersloops: 2 });
  assert.deepEqual([fast.machines, fast.clockRatio, fast.shards, fast.somersloops], [2, 2.5, 6, 4]);
  near(fast.power?.averageMw, 2 * 10 * 2.5 ** 1.5 * 4);
  const eased = row(24, { maxClockRatio: 2.5 });
  assert.deepEqual([eased.machines, eased.shards], [1, 3]);
  near(eased.clockRatio, 2.4);
});

test('reports idle time when the clock cannot go low enough', () => {
  const slow = row(0.05);
  assert.deepEqual([slow.machines, slow.clockRatio], [1, 0.01]);
  near(slow.utilization, 0.5);
  const fixed = row(15, {}, { ...press, clock: { kind: 'fixed', ratio: 1 } });
  assert.deepEqual([fixed.machines, fixed.clockRatio, fixed.utilization], [2, 1, 0.75]);
});

test('rejects settings the machine does not support', () => {
  assert.deepEqual([code(0), code(-1), code(Number.NaN)], ['rate.invalid', 'rate.invalid', 'rate.invalid']);
  assert.deepEqual(
    [code(5, { maxClockRatio: 3 }), code(5, { somersloops: 3 })],
    ['clock.range', 'amplification.range'],
  );
  assert.equal(code(5, { somersloops: 1 }, { ...press, amplification: { kind: 'none' } }), 'amplification.range');
  assert.equal(amplifyOperation({ ...press, amplification: { kind: 'unknown' } }, 1), null);
});

test('totals rows without hiding unknown power', () => {
  const variable = row(
    10,
    {},
    {
      ...press,
      power: { kind: 'recipeVariable', clockExponent: 1.5, profile: 'unknown', constantMw: 100, spanMw: 200 },
    },
  );
  const unknown = row(10, {}, { ...press, recipeId: 'Mystery', power: { kind: 'unknown' } });
  assert.deepEqual(totalSchedule([row(10), row(20)]), {
    machines: 3,
    somersloops: 0,
    shards: 0,
    minMw: 30,
    maxMw: 30,
    averageMw: 30,
    unknownPower: [],
  });
  const mixed = totalSchedule([row(10), variable]);
  assert.deepEqual([mixed.minMw, mixed.maxMw, mixed.averageMw], [110, 310, null]);
  const partial = totalSchedule([row(10), unknown]);
  assert.deepEqual([partial.maxMw, partial.averageMw, partial.unknownPower], [10, null, ['Mystery']]);
});

const solve = highsSolver(await loadHighs());
test('plans with an amplified recipe', () => {
  const amplified = amplifyOperation(press, 2)!;
  assert.deepEqual([amplified.inputs[0].amount, amplified.outputs[0].amount], [3, 4]);
  const item = {
    form: 'solid',
    unit: 'item',
    resource: false,
    fuelEnergyMjPerUnit: null,
    sink: { kind: 'unknown' },
  } as const;
  const plan = solvePlan(
    { items: { Ore: item, Plate: item } },
    [amplified],
    {
      targets: [{ itemId: 'Plate', perMinute: 40 }],
      recipeIds: ['Plate'],
      resources: [{ itemId: 'Ore', maxPerMinute: null, weight: 1 }],
    },
    solve,
  );
  assert.equal(plan.status, 'optimal');
  if (plan.status !== 'optimal') return;
  near(plan.resources[0].perMinute, 30, 'half the usual ore');
  const machines = row(plan.operations[0].cyclesPerMinute, { somersloops: 2 });
  assert.deepEqual([machines.machines, machines.somersloops, machines.power?.averageMw], [1, 2, 40]);
});

const installedPath = process.env.FICSITOPS_INSTALLED_DATASET;
test('schedules real plans so machines cover every rate', { skip: !installedPath }, async () => {
  const loaded = await loadProductionDataset(JSON.parse(readFileSync(installedPath!, 'utf8')));
  assert.ok(loaded.ok);
  const { dataset, operations } = loaded;
  const base = operations.filter((operation) => operation.content === 'base' && !operation.requiresCapacityBound);
  const resources = Object.keys(dataset.items)
    .filter((id) => dataset.items[id].resource)
    .map((itemId) => ({ itemId, maxPerMinute: null, weight: 1 }));
  for (const itemId of [
    'Desc_ModularFrameFused_C',
    'Desc_ComputerSuper_C',
    'Desc_AluminumPlate_C',
    'Desc_DarkMatter_C',
  ]) {
    const plan = solvePlan(
      dataset,
      operations,
      {
        targets: [{ itemId, perMinute: 7.5 }],
        recipeIds: base.map(({ recipeId }) => recipeId),
        resources,
      },
      solve,
    );
    assert.equal(plan.status, 'optimal', itemId);
    if (plan.status !== 'optimal') continue;
    const rows = plan.operations.map(({ recipeId, cyclesPerMinute }) => {
      const operation = base.find((candidate) => candidate.recipeId === recipeId)!;
      const machines = row(cyclesPerMinute, {}, operation);
      near(
        machines.machines * machines.clockRatio * machines.utilization * operation.baseCyclesPerMinute,
        cyclesPerMinute,
        recipeId,
      );
      return machines;
    });
    const total = totalSchedule(rows);
    assert.deepEqual(total.unknownPower, []);
    assert.ok(total.minMw > 0 && total.maxMw >= total.minMw);
    console.log(itemId, JSON.stringify(total));
  }
});

test('runs at 100% and idles before the research that unlocks clocks', () => {
  const locked = row(15, { lockedClock: true, maxClockRatio: 2 });
  assert.deepEqual([locked.machines, locked.clockRatio, locked.utilization, locked.shards], [2, 1, 0.75, 0]);
  const unlocked = row(15);
  assert.deepEqual([unlocked.clockRatio, unlocked.utilization], [0.75, 1]);
});
