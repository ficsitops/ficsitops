import assert from 'node:assert/strict';
import { test } from 'node:test';
import loadHighs from 'highs';
import { highsSolver } from '../src/linear-program.ts';
import type { loadProductionDataset, Operation } from '../src/load-dataset.ts';
import { maxRate } from '../src/max-rate.ts';
import { planFactory, type FactoryRequest } from '../src/plan-factory.ts';
import type { WorkerRequest } from '../src/planner-worker.ts';
import { createPlanner } from '../src/planner.ts';

type Loaded = Extract<Awaited<ReturnType<typeof loadProductionDataset>>, { ok: true }>;
const item = {
  form: 'solid',
  unit: 'item',
  resource: false,
  fuelEnergyMjPerUnit: null,
  sink: { kind: 'unknown' },
} as const;
const operation = {
  recipeId: 'Plate',
  buildingId: 'Press',
  content: 'base',
  variant: 'standard',
  baseCyclesPerMinute: 10,
  inputs: [{ itemId: 'Ore', amount: 3, unit: 'item' }],
  outputs: [{ itemId: 'Plate', amount: 2, unit: 'item' }],
  recipeAvailability: { kind: 'always' },
  buildingAvailability: { kind: 'always' },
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
} satisfies Operation;
const loaded = { dataset: { items: { Ore: item, Plate: item } }, operations: [operation] } as unknown as Loaded;
const request = (perMinute: number, machines?: FactoryRequest['machines']): FactoryRequest => ({
  targets: [{ itemId: 'Plate', perMinute }],
  recipeIds: ['Plate'],
  resources: [{ itemId: 'Ore', maxPerMinute: null, weight: 1 }],
  machines,
});

test('plans a factory with machine settings', async () => {
  const solve = highsSolver(await loadHighs());
  const plain = planFactory(loaded, request(40), solve);
  assert.equal(plain.status, 'optimal');
  if (plain.status === 'optimal') assert.deepEqual([plain.totals.machines, plain.totals.averageMw], [2, 20]);
  const boosted = planFactory(loaded, request(40, { Plate: { somersloops: 2 } }), solve);
  assert.equal(boosted.status, 'optimal');
  if (boosted.status === 'optimal') {
    assert.deepEqual([boosted.totals.machines, boosted.totals.somersloops, boosted.totals.averageMw], [1, 2, 40]);
    assert.equal(Math.round(boosted.resources[0].perMinute), 30);
  }
  const codes = (machines: FactoryRequest['machines']) => {
    const result = planFactory(loaded, request(40, machines), solve);
    return result.status === 'invalid' ? result.diagnostics.map(({ code }) => code) : result.status;
  };
  assert.deepEqual(codes({ Nope: {} }), ['plan.recipe']);
  assert.deepEqual(codes({ Plate: { somersloops: 3 } }), ['amplification.range']);
  assert.deepEqual(codes({ Plate: { maxClockRatio: 3 } }), ['clock.range']);
  const stations = {
    ...loaded,
    operations: [operation, { ...operation, buildingId: 'Mill', amplification: { kind: 'none' } }],
  } as Loaded;
  const status = (buildingIds?: string[]) =>
    planFactory(stations, { ...request(40, { Plate: { somersloops: 2 } }), buildingIds }, solve).status;
  assert.deepEqual([status(['Press']), status()], ['optimal', 'invalid']);
});

test('saves machines or power when asked, by choosing another recipe', async () => {
  const solve = highsSolver(await loadHighs());
  const cast = {
    ...operation,
    recipeId: 'Cast',
    baseCyclesPerMinute: 40,
    inputs: [{ ...operation.inputs[0], amount: 4 }],
    power: { ...operation.power, baseMw: 60 },
  };
  const both = { ...loaded, operations: [operation, cast] } as unknown as Loaded;
  const used = (change: Partial<FactoryRequest>) => {
    const plan = planFactory(both, { ...request(80), recipeIds: ['Plate', 'Cast'], ...change }, solve);
    assert.ok(plan.status === 'optimal', JSON.stringify(plan));
    return [plan.machines.map(({ recipeId }) => recipeId), plan.totals.machines, plan.totals.averageMw];
  };
  assert.deepEqual(used({}), [['Plate'], 4, 40]);
  assert.deepEqual(used({ priority: 'machines' }), [['Cast'], 1, 60]);
  assert.deepEqual(used({ priority: 'power' }), [['Plate'], 4, 40]);
  assert.deepEqual(used({ priority: 'power', machines: { Plate: { maxClockRatio: 2.5 } } })[0], ['Cast']);
  const mystery = { ...operation, recipeId: 'Mystery', power: { kind: 'unknown' } };
  const unknown = { ...loaded, operations: [operation, mystery] } as unknown as Loaded;
  const plan = planFactory(unknown, { ...request(80), recipeIds: ['Plate', 'Mystery'], priority: 'power' }, solve);
  assert.ok(plan.status === 'optimal');
  assert.deepEqual(
    plan.machines.map(({ recipeId }) => recipeId),
    ['Plate'],
  );
});

test('finds the most a request can make', async () => {
  const solve = highsSolver(await loadHighs());
  const most = (ore: number | null, change: Partial<FactoryRequest> = {}) =>
    maxRate(
      (asked) => planFactory(loaded, asked, solve),
      {
        ...request(0),
        resources: [{ itemId: 'Ore', maxPerMinute: ore, weight: 1 }],
        ...change,
      },
      'Plate',
    );
  assert.deepEqual(await most(480), { status: 'found', perMinute: 320 });
  assert.deepEqual(await most(0.1), { status: 'found', perMinute: 0.0666666 });
  assert.deepEqual(await most(480, { supplies: [{ itemId: 'Plate', maxPerMinute: 5 }] }), {
    status: 'found',
    perMinute: 325,
  });
  assert.deepEqual(await most(480, { targets: [{ itemId: 'Ore', perMinute: 30 }] }), {
    status: 'found',
    perMinute: 300,
  });
  assert.deepEqual(await most(480, { targets: [{ itemId: 'Ore', perMinute: 500 }] }), {
    status: 'blocked',
    itemId: 'Ore',
  });
  assert.deepEqual([await most(null), await most(0)], [{ status: 'unlimited' }, { status: 'none' }]);
  assert.deepEqual(await most(3e6), { status: 'found', perMinute: 2e6 });
  assert.deepEqual(await most(7.5e-7), { status: 'found', perMinute: 5e-7 });
  assert.deepEqual(await most(3e6, { targets: [{ itemId: 'Ore', perMinute: 2e6 }] }), {
    status: 'found',
    perMinute: 666666,
  });
});

function fakeWorker() {
  const sent: WorkerRequest[] = [];
  const port = {
    onmessage: null as Worker['onmessage'],
    onerror: null as Worker['onerror'],
    terminated: false,
    postMessage: (message: WorkerRequest) => {
      sent.push(message);
    },
    terminate() {
      port.terminated = true;
    },
  };
  const reply = async (index: number, body: { value: unknown } | { error: string }) => {
    port.onmessage?.call(port as never, { data: { id: sent[index].id, ...body } } as MessageEvent);
    await new Promise((resolve) => setImmediate(resolve));
  };
  return { sent, port, reply, planner: createPlanner(port as unknown as Worker) };
}

test('keeps only the newest plan and never runs the ones between', async () => {
  const { sent, reply, planner } = fakeWorker();
  const [first, second, third] = [1, 2, 3].map((rate) => planner.plan(request(rate)));
  assert.equal(sent.length, 1);
  assert.equal(await second, null);
  await reply(0, { value: 'old' });
  assert.equal(await first, null);
  assert.equal(sent.length, 2);
  await reply(1, { value: 'new' });
  assert.equal(await third, 'new');
});

test('hides the error of a replaced plan', async () => {
  const { reply, planner } = fakeWorker();
  const first = planner.plan(request(1));
  const second = planner.plan(request(2));
  await reply(0, { error: 'old problem' });
  assert.equal(await first, null);
  await reply(1, { value: 'new' });
  assert.equal(await second, 'new');
});

test('a new dataset discards plans made for the old one', async () => {
  const { reply, planner } = fakeWorker();
  const old = planner.plan(request(1));
  const load = planner.load({});
  await reply(0, { value: 'old' });
  assert.equal(await old, null);
  await reply(1, { value: 'loaded' });
  assert.equal(await load, 'loaded');
});

test('reports worker errors and recovers, and stops cleanly', async () => {
  const { port, reply, planner } = fakeWorker();
  const failed = assert.rejects(planner.plan(request(1)), /no wasm/);
  await reply(0, { error: 'no wasm' });
  await failed;
  const retried = planner.plan(request(1));
  await reply(1, { value: 'fine' });
  assert.equal(await retried, 'fine');
  const open = [planner.plan(request(1)), planner.plan(request(2))].map((plan) => assert.rejects(plan, /closed/));
  planner.close();
  await Promise.all(open);
  assert.equal(port.terminated, true);
  await assert.rejects(planner.plan(request(1)), /closed/);
});
