import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import loadHighs from 'highs';
import { highsSolver } from '../../../packages/solver/src/linear-program.ts';
import { loadProductionDataset } from '../../../packages/solver/src/load-dataset.ts';
import { planFactory } from '../../../packages/solver/src/plan-factory.ts';
import { defaultDraft, draftRequest, type Loaded, type PlanDraft } from './game-data.ts';
import { defaultLogistics } from './logistics.ts';
import { availableCarriers, linesFor, overloadedMachines } from './transport.ts';
import { completeThroughTier, unlockChoices } from './unlocks.ts';

const solve = highsSolver(await loadHighs());
const load = async (path: string | URL) =>
  (await loadProductionDataset(JSON.parse(readFileSync(path, 'utf8')))) as Loaded;

test('picks the slowest line that is enough, and more of the fastest when none is', () => {
  const belts = [
    { buildingId: 'Slow', perMinute: 60 },
    { buildingId: 'Fast', perMinute: 120 },
  ];
  assert.deepEqual(linesFor(belts, 60), { buildingId: 'Slow', lines: 1 });
  assert.deepEqual(linesFor(belts, 60.001), { buildingId: 'Fast', lines: 1 });
  assert.deepEqual(linesFor(belts, 120 * (1 + 1e-14)), { buildingId: 'Fast', lines: 1 });
  assert.deepEqual(linesFor(belts, 240), { buildingId: 'Fast', lines: 2 });
  assert.deepEqual(linesFor(belts, 240.001), { buildingId: 'Fast', lines: 3 });
  assert.equal(linesFor([], 1), null);
});

test('uses nothing whose unlock is unknown once the unlock filter is on', async () => {
  const loaded = await load(new URL('./sample/dataset.json', import.meta.url));
  assert.deepEqual(availableCarriers(loaded, null), {
    item: [{ buildingId: 'Build_SynthBelt_C', perMinute: 35 }],
    m3: [{ buildingId: 'Build_SynthPipe_C', perMinute: 90 }],
  });
  assert.deepEqual(availableCarriers(loaded, new Set()), { item: [], m3: [] });
});

const installed = process.env.FICSITOPS_INSTALLED_DATASET;
test('follows the 1.2.5.3 tiers and finds machines one belt cannot serve', { skip: !installed }, async () => {
  const loaded = await load(installed!);
  const choices = unlockChoices(loaded);
  for (const id of ['Schematic_3-1_C', 'ResourceSink_NoIndicator_PipelineMK1_C']) {
    assert.ok(
      choices.some((choice) => choice.id === id),
      id,
    );
    assert.deepEqual(
      availableCarriers(loaded, new Set([id])).m3.map(({ perMinute }) => perMinute),
      [300],
    );
  }
  const at = (tier: number) => {
    const { item, m3 } = availableCarriers(loaded, completeThroughTier(choices, new Set(), tier));
    return [item, m3].map((rows) => rows.map(({ perMinute }) => perMinute));
  };
  assert.deepEqual(at(1), [[60], []]);
  assert.deepEqual(at(3), [[60, 120], [300]]);
  assert.deepEqual(at(9), [
    [60, 120, 270, 480, 780, 1200],
    [300, 600],
  ]);

  const overloaded = (change: Partial<PlanDraft>, tier: number) => {
    const { request } = draftRequest(loaded, {
      ...defaultDraft(loaded),
      targets: [{ key: 1, itemId: 'Desc_IronScrew_C', rate: '400' }],
      ...change,
    });
    const plan = planFactory(loaded, request!, solve);
    assert.ok(plan.status === 'optimal');
    return overloadedMachines(
      plan,
      request!,
      loaded,
      availableCarriers(loaded, completeThroughTier(choices, new Set(), tier)),
    );
  };
  assert.deepEqual(overloaded({}, 2), []);
  const fast = { machines: { Recipe_Screw_C: { maxClockRatio: 2.5, somersloops: 1 } } };
  const [found, ...others] = overloaded(fast, 3);
  assert.equal(others.length, 0);
  assert.deepEqual(
    [found.recipeId, found.side, Math.round(found.perMinute), found.carrierId],
    ['Recipe_Screw_C', 'outputs', 200, 'Build_ConveyorBeltMk2_C'],
  );
  assert.deepEqual(overloaded(fast, 5), []);
});

test('compares the rate while a machine is running, not the average', async () => {
  const loaded = await load(new URL('./sample/dataset.json', import.meta.url));
  const { request } = draftRequest(loaded, {
    ...defaultDraft(loaded),
    targets: [{ key: 1, itemId: 'Desc_SynthPlate_C', rate: '20' }],
  });
  const plan = planFactory(loaded, request!, solve);
  assert.ok(plan.status === 'optimal');
  const carriers = availableCarriers(loaded, null);
  assert.deepEqual(overloadedMachines(plan, request!, loaded, carriers), []);
  const mostlyIdle = { ...plan, machines: plan.machines.map((row) => ({ ...row, utilization: row.utilization / 10 })) };
  assert.notDeepEqual(overloadedMachines(mostlyIdle, request!, loaded, carriers), []);
});

test(
  'combines an alternate, an overclocked machine and two belt tiers in one 1.2.5.3 plan',
  { skip: !installed },
  async () => {
    const loaded = await load(installed!);
    const choices = unlockChoices(loaded);
    const base = defaultDraft(loaded);
    const run = (tier: number, alternate: boolean) => {
      const completed = completeThroughTier(
        choices,
        new Set(alternate ? ['Schematic_Alternate_Screw_C', 'Research_PowerSlugs_2_C'] : []),
        tier,
      );
      const recipeIds = new Set([...base.recipeIds, 'Recipe_Alternate_Screw_C']);
      recipeIds.delete('Recipe_Screw_C');
      const { request } = draftRequest(loaded, {
        ...base,
        completed,
        recipeIds,
        targets: [
          { key: 1, itemId: 'Desc_IronScrew_C', rate: '250' },
          { key: 2, itemId: 'Desc_IronRod_C', rate: '15' },
        ],
        machines: { Recipe_Alternate_Screw_C: { maxClockRatio: 2.5, somersloops: 0 } },
      });
      const plan = planFactory(loaded, request!, solve);
      if (plan.status !== 'optimal') return null;
      const carriers = availableCarriers(loaded, completed);
      const belt = (perMinute: number) => {
        const line = linesFor(carriers.item, perMinute)!;
        return `${line.lines} ${line.buildingId}`;
      };
      return {
        rows: plan.machines
          .map(({ recipeId, machines, clockRatio, shards }) => [
            recipeId,
            machines,
            Number(clockRatio.toFixed(6)),
            shards,
          ])
          .sort(),
        belts: { screws: belt(250), castIngots: belt(62.5), rodIngots: belt(15) },
        overloaded: overloadedMachines(plan, request!, loaded, carriers).map(
          ({ recipeId, side, perMinute, carrierId }) => [recipeId, side, Number(perMinute.toFixed(6)), carrierId],
        ),
      };
    };
    const rows = [
      ['Recipe_Alternate_Screw_C', 2, 2.5, 6],
      ['Recipe_IngotIron_C', 3, 1, 0],
      ['Recipe_IronRod_C', 1, 1, 0],
    ];
    assert.equal(run(2, false), null, 'a locked alternate is not used, even when it is switched on');
    assert.deepEqual(run(2, true), {
      rows,
      belts: {
        screws: '3 Build_ConveyorBeltMk2_C',
        castIngots: '1 Build_ConveyorBeltMk2_C',
        rodIngots: '1 Build_ConveyorBeltMk1_C',
      },
      overloaded: [['Recipe_Alternate_Screw_C', 'outputs', 125, 'Build_ConveyorBeltMk2_C']],
    });
    assert.deepEqual(run(4, true), {
      rows,
      belts: {
        screws: '1 Build_ConveyorBeltMk3_C',
        castIngots: '1 Build_ConveyorBeltMk2_C',
        rodIngots: '1 Build_ConveyorBeltMk1_C',
      },
      overloaded: [],
    });
  },
);

test('sizes lines with the chosen tiers, and never one that is locked', { skip: !installed }, async () => {
  const loaded = await load(installed!);
  const rates = (completed: PlanDraft['completed'], part: Partial<typeof defaultLogistics>) => {
    const { item, m3 } = availableCarriers(loaded, completed, { ...defaultLogistics, ...part });
    return [item, m3].map((rows) => rows.map(({ perMinute }) => perMinute));
  };
  const mk3 = { belt: 'Build_ConveyorBeltMk3_C', pipe: 'Build_Pipeline_C' };
  assert.deepEqual(rates(null, mk3), [[60, 120, 270], [300]]);
  assert.deepEqual(rates(null, { ...mk3, sameTier: true }), [[270], [300]]);
  assert.deepEqual(rates(null, { sameTier: true }), [[1200], [600]]);
  assert.deepEqual(rates(null, { belt: 'Build_Gone_C' })[0], [60, 120, 270, 480, 780, 1200]);
  const early = completeThroughTier(unlockChoices(loaded), new Set(), 2);
  assert.deepEqual(rates(early, { ...mk3, sameTier: true })[0], [120]);
});
