import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import loadHighs from 'highs';
import type { ManufacturingDatasetV1 } from '../src/dataset-schema.ts';
import { highsSolver } from '../src/linear-program.ts';
import { loadProductionDataset, type Operation } from '../src/load-dataset.ts';
import { quantityGoals } from '../src/quantity-goals.ts';
import { runMachine } from '../src/run-machine.ts';
import { solvePlan, type PlanRequest } from '../src/solve-plan.ts';

const solve = highsSolver(await loadHighs());
type Items = ManufacturingDatasetV1['items'];
type Side = Record<string, number>;

test('combines quantities before calculating delivery rates and rejects invalid arithmetic', () => {
  assert.deepEqual(
    quantityGoals(
      [
        { itemId: 'Plate', count: 18 },
        { itemId: 'Plate', count: 12 },
        { itemId: 'Brine', count: 7.5 },
      ],
      30,
    ),
    [
      { itemId: 'Plate', perMinute: 1 },
      { itemId: 'Brine', perMinute: 0.25 },
    ],
  );
  for (const invalid of [0, -1, Infinity, NaN]) {
    assert.throws(() => quantityGoals([{ itemId: 'Plate', count: 1 }], invalid), RangeError);
    assert.throws(() => quantityGoals([{ itemId: 'Plate', count: invalid }], 30), RangeError);
  }
  assert.throws(() => quantityGoals([{ itemId: 'Plate', count: Number.MAX_VALUE }], 0.5), RangeError);
});

function near(actual: number | null | undefined, expected: number, message?: string) {
  assert.ok(
    typeof actual === 'number' && Math.abs(actual - expected) <= 1e-5 * Math.max(1, Math.abs(expected)),
    `${message ?? 'value'}: expected ${expected}, got ${actual}`,
  );
}

const items: Items = Object.fromEntries(
  ['Ore', 'Brine', 'Plate', 'Gear', 'Slag', 'Spark'].map((name) => [
    name,
    {
      form: name === 'Brine' ? 'liquid' : 'solid',
      unit: name === 'Brine' ? 'm3' : 'item',
      resource: name === 'Ore' || name === 'Brine',
      fuelEnergyMjPerUnit: null,
      sink:
        name === 'Brine' ? { kind: 'blocked' } : name === 'Slag' ? { kind: 'unknown' } : { kind: 'allowed', points: 1 },
    },
  ]),
);

function operation(recipeId: string, inputs: Side, outputs: Side, extra: Partial<Operation> = {}): Operation {
  const side = (amounts: Side) =>
    Object.entries(amounts).map(([itemId, amount]) => ({ itemId, amount, unit: items[itemId].unit }));
  return {
    recipeId,
    buildingId: 'Press',
    content: 'base',
    variant: 'standard',
    recipeAvailability: { kind: 'always' },
    buildingAvailability: { kind: 'always' },
    baseCyclesPerMinute: 10,
    inputs: side(inputs),
    outputs: side(outputs),
    requiresCapacityBound: Object.keys(inputs).length === 0,
    clock: {
      kind: 'adjustable',
      ratio: { min: 0.01, max: 2.5 },
      withoutShardsMax: 1,
      incrementPerShard: 0.5,
      maxShards: 3,
    },
    amplification: { kind: 'output', slots: 2, incrementPerSlot: 0.5, powerExponent: 2 },
    power: { kind: 'fixed', baseMw: 10, clockExponent: 1.5 },
    ...extra,
  };
}

const operations = [
  operation('Plate', { Ore: 3 }, { Plate: 2 }),
  operation('PlateAlt', { Ore: 2, Brine: 1 }, { Plate: 2 }),
  operation('Gear', { Plate: 4, Ore: 1 }, { Gear: 1 }),
  operation('Wash', { Ore: 2, Brine: 3 }, { Plate: 1, Slag: 1, Brine: 2 }),
  operation('Reclaim', { Slag: 2 }, { Ore: 1 }),
  operation('Spark', {}, { Spark: 5 }),
];
const free = [
  { itemId: 'Ore', maxPerMinute: null, weight: 1 },
  { itemId: 'Brine', maxPerMinute: null, weight: 0.1 },
];

function plan(request: Partial<PlanRequest>) {
  return solvePlan({ items }, operations, { targets: [], recipeIds: [], resources: free, ...request }, solve);
}
function optimal(request: Partial<PlanRequest>) {
  const result = plan(request);
  assert.equal(result.status, 'optimal', JSON.stringify(result));
  return result as Extract<typeof result, { status: 'optimal' }>;
}
const rate = (result: ReturnType<typeof optimal>, id: string) =>
  result.operations.find(({ recipeId }) => recipeId === id)?.cyclesPerMinute ?? 0;

test('solves a chain with a shared intermediate', () => {
  const result = optimal({
    targets: [
      { itemId: 'Gear', perMinute: 5 },
      { itemId: 'Plate', perMinute: 10 },
    ],
    recipeIds: ['Plate', 'Gear'],
  });
  near(rate(result, 'Gear'), 5);
  near(rate(result, 'Plate'), 15);
  near(result.operations.find(({ recipeId }) => recipeId === 'Plate')?.machineEquivalents, 1.5);
  near(result.resources[0].perMinute, 50, 'ore');
  assert.deepEqual(result.surplus, []);
});

test('uses supplies first and reports the spare', () => {
  const partial = optimal({
    targets: [{ itemId: 'Plate', perMinute: 20 }],
    recipeIds: ['Plate'],
    supplies: [{ itemId: 'Plate', maxPerMinute: 8 }],
  });
  near(partial.supplies[0].usedPerMinute, 8);
  near(partial.resources[0].perMinute, 18);
  const excess = optimal({
    targets: [{ itemId: 'Plate', perMinute: 20 }],
    recipeIds: ['Plate'],
    supplies: [{ itemId: 'Plate', maxPerMinute: 50 }],
  });
  near(excess.supplies[0].usedPerMinute, 20);
  near(excess.supplies[0].sparePerMinute, 30);
  assert.deepEqual([excess.operations, excess.resources, excess.surplus], [[], [], []]);
});

test('picks the recipe mix with the lowest weighted resource use', () => {
  const request = { targets: [{ itemId: 'Plate', perMinute: 20 }], recipeIds: ['Plate', 'PlateAlt'] };
  near(rate(optimal(request), 'PlateAlt'), 10, 'cheap brine');
  const costly = [{ ...free[0] }, { ...free[1], weight: 5 }];
  near(rate(optimal({ ...request, resources: costly }), 'Plate'), 10, 'costly brine');
  const limited = optimal({ ...request, resources: [free[0], { ...free[1], maxPerMinute: 4 }] });
  near(rate(limited, 'PlateAlt'), 4, 'limited brine');
  near(rate(limited, 'Plate'), 6, 'remainder');
});

test('reports a co-product and closes a recycling loop', () => {
  const targets = [{ itemId: 'Plate', perMinute: 10 }];
  const open = optimal({ targets, recipeIds: ['Wash'] });
  assert.equal(open.surplus.length, 1);
  near(open.surplus[0].perMinute, 10);
  assert.deepEqual([open.surplus[0].itemId, open.surplus[0].sink], ['Slag', 'unknown']);
  near(open.resources.find(({ itemId }) => itemId === 'Brine')?.perMinute, 10, 'net brine');
  const closed = optimal({ targets, recipeIds: ['Wash', 'Reclaim'] });
  assert.deepEqual(closed.surplus, []);
  near(closed.resources.find(({ itemId }) => itemId === 'Ore')?.perMinute, 15, 'net ore');
});

test('uses only the buildings that are unlocked', () => {
  const stations = [
    operation('Plate', { Ore: 3 }, { Plate: 2 }, { buildingId: 'Slow', baseCyclesPerMinute: 5 }),
    operation('Plate', { Ore: 3 }, { Plate: 2 }, { buildingId: 'Fast', baseCyclesPerMinute: 50 }),
  ];
  const run = (buildingIds?: string[]) =>
    solvePlan(
      { items },
      stations,
      {
        targets: [{ itemId: 'Plate', perMinute: 20 }],
        recipeIds: ['Plate'],
        buildingIds,
        resources: free,
      },
      solve,
    );
  const used = (result: ReturnType<typeof run>) =>
    result.status === 'optimal' ? result.operations.map((row) => row.buildingId) : result.status;
  assert.deepEqual(used(run()), ['Fast']);
  assert.deepEqual(used(run(['Slow'])), ['Slow']);
  assert.equal(used(run([])), 'infeasible');
  const unknown = run(['Nope']);
  assert.deepEqual(unknown.status === 'invalid' && unknown.diagnostics.map(({ code }) => code), ['plan.building']);
});

test('keeps a small co-product in a very large plan', () => {
  const byproduct = operation('Fizz', { Brine: 1 }, { Spark: 1, Slag: 1 });
  for (const [large, small] of [
    [1_000_000, 0.5],
    [100_000_000, 0.01],
  ]) {
    const result = solvePlan(
      { items },
      [...operations, byproduct],
      {
        targets: [
          { itemId: 'Gear', perMinute: large },
          { itemId: 'Spark', perMinute: small },
        ],
        recipeIds: ['Plate', 'Gear', 'Fizz'],
        resources: free,
      },
      solve,
    );
    assert.ok(result.status === 'optimal', JSON.stringify(result));
    assert.deepEqual(
      result.surplus.map(({ itemId }) => itemId),
      ['Slag'],
    );
    near(result.surplus[0].perMinute / small, 1);
  }
});

test('reports a small leftover of an item with a large flow', () => {
  const emit = operation('Emit', { Ore: 1 }, { Slag: 1_000_001, Gear: 1 });
  const burn = operation('Burn', { Slag: 1_000_000, Gear: 1 }, { Spark: 1 });
  const result = solvePlan(
    { items },
    [emit, burn],
    {
      targets: [{ itemId: 'Spark', perMinute: 1 }],
      recipeIds: ['Emit', 'Burn'],
      resources: free,
    },
    solve,
  );
  assert.ok(result.status === 'optimal', JSON.stringify(result));
  assert.deepEqual(
    result.surplus.map(({ itemId }) => itemId),
    ['Slag'],
  );
  near(result.surplus[0].perMinute, 1);
});

test('reports a small target that cannot be made beside a huge one', () => {
  for (const [large, small] of [
    [100_000_000, 0.5],
    [100_000_000, 0.01],
    [1000, 0.001],
  ]) {
    const targets = [
      { itemId: 'Plate', perMinute: large },
      { itemId: 'Spark', perMinute: small },
    ];
    const missing = plan({ targets, recipeIds: ['Plate'] });
    assert.deepEqual(
      missing.status === 'infeasible' && missing.unmet.map(({ itemId }) => itemId),
      ['Spark'],
      `${large} and ${small}`,
    );
    const made = plan({
      targets,
      recipeIds: ['Plate', 'Spark'],
      operationCaps: [{ recipeId: 'Spark', maxOperationCyclesPerMinute: 1 }],
    });
    assert.ok(made.status === 'optimal', JSON.stringify(made));
    near(
      made.operations.find(({ recipeId }) => recipeId === 'Spark')?.cyclesPerMinute,
      small / 5,
      `${large} and ${small}`,
    );
  }
});

test('needs no limit for a recipe whose stations are all locked', () => {
  const elsewhere = operation('Plate', { Ore: 3 }, { Plate: 2 }, { buildingId: 'Mill' });
  const result = solvePlan(
    { items },
    [elsewhere, operation('Spark', {}, { Spark: 5 })],
    {
      targets: [{ itemId: 'Plate', perMinute: 2 }],
      recipeIds: ['Plate', 'Spark'],
      buildingIds: ['Mill'],
      resources: free,
    },
    solve,
  );
  assert.equal(result.status, 'optimal');
});

test('uses a supply before a zero-weight resource', () => {
  const result = optimal({
    targets: [{ itemId: 'Plate', perMinute: 20 }],
    recipeIds: ['PlateAlt'],
    supplies: [{ itemId: 'Brine', maxPerMinute: 4 }],
    resources: [
      { itemId: 'Ore', maxPerMinute: null, weight: 1 },
      { itemId: 'Brine', maxPerMinute: null, weight: 0 },
    ],
  });
  assert.equal(result.supplies[0].usedPerMinute, 4);
  near(result.resources.find(({ itemId }) => itemId === 'Brine')?.perMinute, 6);
});

test('explains what an impossible plan can still achieve', () => {
  const result = plan({
    targets: [{ itemId: 'Plate', perMinute: 20 }],
    recipeIds: ['Plate'],
    resources: [{ itemId: 'Ore', maxPerMinute: 15, weight: 1 }],
  });
  assert.equal(result.status, 'infeasible');
  if (result.status === 'infeasible') near(result.unmet[0].achievablePerMinute, 10);
  const missing = plan({ targets: [{ itemId: 'Gear', perMinute: 3 }] });
  assert.deepEqual(missing, {
    status: 'infeasible',
    unmet: [{ itemId: 'Gear', requestedPerMinute: 3, achievablePerMinute: 0 }],
  });
});

test('requires and enforces a limit on a recipe without inputs', () => {
  const targets = [{ itemId: 'Spark', perMinute: 20 }];
  const unbounded = plan({ targets, recipeIds: ['Spark'] });
  assert.equal(unbounded.status === 'invalid' && unbounded.diagnostics[0].code, 'operation.capacityRequired');
  const cap = (value: number) => [{ recipeId: 'Spark', maxOperationCyclesPerMinute: value }];
  near(rate(optimal({ targets, recipeIds: ['Spark'], operationCaps: cap(4) }), 'Spark'), 4);
  const short = plan({ targets, recipeIds: ['Spark'], operationCaps: cap(3) });
  if (short.status !== 'infeasible') assert.fail(short.status);
  near(short.unmet[0].achievablePerMinute, 15);
  assert.equal(plan({ targets, recipeIds: ['Spark'], operationCaps: cap(0) }).status, 'infeasible');
});

test('accepts zero demand and rejects bad requests', () => {
  assert.deepEqual(optimal({ targets: [{ itemId: 'Plate', perMinute: 0 }], recipeIds: ['Plate'] }).operations, []);
  assert.deepEqual(optimal({}).operations, []);
  const codes = (request: Partial<PlanRequest>) => {
    const result = plan(request);
    return result.status === 'invalid' ? result.diagnostics.map(({ code }) => code) : result.status;
  };
  assert.deepEqual(codes({ targets: [{ itemId: 'Nope', perMinute: 1 }] }), ['plan.item']);
  assert.deepEqual(codes({ targets: [{ itemId: 'Plate', perMinute: -1 }] }), ['plan.rate']);
  assert.deepEqual(codes({ targets: [{ itemId: 'Plate', perMinute: Number.NaN }] }), ['plan.rate']);
  assert.deepEqual(codes({ recipeIds: ['Nope'] }), ['plan.recipe']);
  assert.deepEqual(codes({ recipeIds: ['Plate', 'Plate'] }), ['plan.duplicate']);
  assert.deepEqual(codes({ resources: [{ ...free[0], weight: -1 }] }), ['plan.weight']);
});

test('gives the same answer at any size and in any request order', () => {
  const request = (size: number): Partial<PlanRequest> => ({
    targets: [
      { itemId: 'Gear', perMinute: size },
      { itemId: 'Plate', perMinute: 3 * size },
    ],
    recipeIds: ['Plate', 'PlateAlt', 'Gear', 'Wash', 'Reclaim'],
  });
  const base = optimal(request(1));
  for (const size of [0.001, 1e6]) {
    const scaled = optimal(request(size));
    assert.deepEqual(
      scaled.operations.map(({ recipeId }) => recipeId),
      base.operations.map(({ recipeId }) => recipeId),
    );
    scaled.operations.forEach((row, index) => near(row.cyclesPerMinute / size, base.operations[index].cyclesPerMinute));
  }
  const { targets, recipeIds } = request(1);
  assert.deepEqual(
    optimal({
      targets: [...targets!].reverse(),
      recipeIds: [...recipeIds!].reverse(),
      resources: [...free].reverse(),
    }),
    base,
  );
});

test('applies clock and Somersloops to one machine', () => {
  const base = operations[0];
  const run = (setup: Parameters<typeof runMachine>[1], op = base) => {
    const result = runMachine(op, setup);
    assert.ok(result.ok, JSON.stringify(result));
    return result as Extract<typeof result, { ok: true }>;
  };
  const boosted = run({ clockRatio: 0.5, somersloops: 1 });
  near(boosted.inputs[0].perMinute, 15);
  near(boosted.outputs[0].perMinute, 15);
  near(boosted.power?.averageMw, 10 * 0.5 ** 1.5 * 2.25);
  assert.deepEqual(
    [1, 1.01, 1.5, 2.5].map((clockRatio) => run({ clockRatio }).shards),
    [0, 1, 1, 3],
  );
  const variable = (profile: 'linearRamp' | 'stepSequence' | 'unknown') => ({
    ...base,
    power: { kind: 'recipeVariable' as const, clockExponent: 1.5, profile, constantMw: 100, spanMw: 200 },
  });
  for (const profile of ['linearRamp', 'stepSequence'] as const) {
    const { minMw, maxMw, averageMw } = run({}, variable(profile)).power!;
    assert.deepEqual([minMw, maxMw], [100, 300]);
    near(averageMw, 200);
  }
  const encoder = {
    ...variable('stepSequence'),
    power: { ...variable('stepSequence').power, constantMw: 0, spanMw: 2000 },
  };
  const full = run({}, encoder).power!;
  assert.deepEqual([full.minMw, full.maxMw], [0.1, 2000]);
  near(full.averageMw, 1000.01);
  const slow = run({ clockRatio: 0.25 }, encoder).power!;
  assert.deepEqual([slow.minMw, slow.maxMw], [0.1, 250]);
  near(slow.averageMw, 125.01);
  near(run({ clockRatio: 0.01 }).power?.averageMw, 0.1);
  assert.equal(run({}, variable('unknown')).power?.averageMw, null);
  assert.equal(run({}, { ...base, power: { kind: 'unknown' } }).power, null);
  const code = (setup: Parameters<typeof runMachine>[1], op = base) => {
    const result = runMachine(op, setup);
    return result.ok ? 'ok' : result.code;
  };
  assert.deepEqual(
    [code({ clockRatio: 3 }), code({ clockRatio: Number.NaN }), code({ somersloops: 3 }), code({ somersloops: 0.5 })],
    ['clock.range', 'clock.range', 'amplification.range', 'amplification.range'],
  );
  assert.equal(code({ clockRatio: 0.5 }, { ...base, clock: { kind: 'unknown' } }), 'clock.unknown');
  assert.equal(code({ somersloops: 1 }, { ...base, amplification: { kind: 'unknown' } }), 'amplification.unknown');
});

const installedPath = process.env.FICSITOPS_INSTALLED_DATASET;
test('solves installed Tier 1–9 milestone bills with standard recipes', { skip: !installedPath }, async () => {
  const loaded = await loadProductionDataset(JSON.parse(readFileSync(installedPath!, 'utf8')));
  assert.ok(loaded.ok);
  const { dataset, operations } = loaded;
  const standard = operations.filter(({ content, variant }) => content === 'base' && variant === 'standard');
  const recipeIds = [...new Set(standard.map(({ recipeId }) => recipeId))];
  const operationCaps = standard
    .filter(({ requiresCapacityBound }) => requiresCapacityBound)
    .map(({ recipeId, baseCyclesPerMinute }) => ({
      recipeId,
      maxOperationCyclesPerMinute: baseCyclesPerMinute * 1000,
    }));
  const resources = Object.keys(dataset.items)
    .filter((id) => dataset.items[id].resource)
    .map((itemId) => ({ itemId, maxPerMinute: null, weight: 1 }));
  const tiers = new Set<number>();
  for (const [id, { kind, tier, costs, unresolvedCosts }] of Object.entries(dataset.schematics)) {
    if (kind !== 'milestone' || tier === null || tier < 1 || tier > 9 || costs.length === 0) continue;
    assert.equal(unresolvedCosts.length, 0, id);
    const targets = quantityGoals(
      costs.map(({ itemId, amount }) => ({ itemId, count: amount })),
      480,
    );
    const result = solvePlan(dataset, operations, { targets, recipeIds, resources, operationCaps }, solve);
    assert.equal(result.status, 'optimal', `${id}: ${JSON.stringify(result)}`);
    tiers.add(tier);
  }
  assert.deepEqual(
    [...tiers].sort((a, b) => a - b),
    [1, 2, 3, 4, 5, 6, 7, 8, 9],
  );
});

test('solves the locally generated 1.2.5.3 bundle', { skip: !installedPath }, async () => {
  const loaded = await loadProductionDataset(JSON.parse(readFileSync(installedPath!, 'utf8')));
  assert.ok(loaded.ok);
  const { dataset, operations: real } = loaded;
  const find = (id: string) => real.find(({ recipeId }) => recipeId === id)!;
  const resources = Object.keys(dataset.items)
    .filter((id) => dataset.items[id].resource)
    .map((itemId) => ({ itemId, maxPerMinute: null, weight: 1 }));

  const plate = runMachine(find('Recipe_IronPlate_C'), { clockRatio: 0.5, somersloops: 1 });
  assert.ok(plate.ok);
  near(plate.inputs[0].perMinute, 15);
  near(plate.outputs[0].perMinute, 20);
  near(plate.power!.averageMw! / 4, 0.5 ** 1.321929 * 4, 'power ratio');
  const dark = runMachine(find('Recipe_DarkMatter_C'));
  assert.ok(dark.ok);
  assert.deepEqual(dark.power, { minMw: 500, maxMw: 1500, averageMw: 1000 });

  const scrap = solvePlan(
    dataset,
    real,
    {
      targets: [{ itemId: 'Desc_AluminumScrap_C', perMinute: 180 }],
      recipeIds: ['Recipe_AluminaSolution_C', 'Recipe_AluminumScrap_C'],
      resources,
    },
    solve,
  );
  assert.equal(scrap.status, 'optimal');
  if (scrap.status !== 'optimal') return;
  const used = Object.fromEntries(scrap.resources.map(({ itemId, perMinute }) => [itemId, perMinute]));
  near(used.Desc_Water_C, 120, 'net water');
  near(used.Desc_OreBauxite_C, 120, 'bauxite');
  near(used.Desc_Coal_C, 60, 'coal');
  assert.deepEqual(
    scrap.surplus.map(({ itemId }) => itemId),
    ['Desc_Silica_C'],
  );
  near(scrap.surplus[0].perMinute, 50, 'silica');
  assert.deepEqual(
    scrap.operations.map(({ machineEquivalents }) => Number(machineEquivalents.toFixed(5))),
    [1, 0.5],
  );

  const base = real.filter(({ content }) => content === 'base');
  const caps = base
    .filter((op) => op.requiresCapacityBound)
    .map(({ recipeId }) => ({ recipeId, maxOperationCyclesPerMinute: 1000 }));
  const counts: Record<string, number> = {};
  for (const itemId of Object.keys(dataset.items).filter((id) => !dataset.items[id].resource)) {
    const result = solvePlan(
      dataset,
      real,
      {
        targets: [{ itemId, perMinute: 10 }],
        recipeIds: base.map(({ recipeId }) => recipeId),
        resources,
        operationCaps: caps,
      },
      solve,
    );
    counts[result.status] = (counts[result.status] ?? 0) + 1;
    if (result.status !== 'optimal') {
      assert.equal(result.status, 'infeasible', `${itemId}: ${JSON.stringify(result)}`);
      continue;
    }
    const net: Record<string, number> = { [itemId]: -10 };
    const add = (id: string, amount: number) => {
      net[id] = (net[id] ?? 0) + amount;
    };
    result.resources.forEach((row) => add(row.itemId, row.perMinute));
    result.surplus.forEach((row) => add(row.itemId, -row.perMinute));
    for (const row of result.operations) {
      find(row.recipeId).outputs.forEach((amount) => add(amount.itemId, amount.amount * row.cyclesPerMinute));
      find(row.recipeId).inputs.forEach((amount) => add(amount.itemId, -amount.amount * row.cyclesPerMinute));
    }
    for (const [id, value] of Object.entries(net))
      assert.ok(Math.abs(value) < 1e-3, `${itemId}: ${id} off by ${value}`);
  }
  console.log('installed bundle', counts);
});
