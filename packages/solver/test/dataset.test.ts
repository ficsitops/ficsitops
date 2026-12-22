import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadProductionDataset } from '../src/load-dataset.ts';
import { evaluateProgression } from '../src/progression.ts';
import { estimateTransportRun } from '../src/transport-cost.ts';

const familyNames = ['items', 'recipes.automated', 'buildings.manufacturers'];
const manufacturer = {
  roles: ['manufacturer'],
  descriptorId: null,
  construction: [],
  availability: { kind: 'unknown' },
  manufacturingSpeed: 2,
  clock: { kind: 'fixed', ratio: 1 },
  amplification: { kind: 'none' },
  activePower: { kind: 'fixed', baseMw: 10, clockExponent: 1.32 },
};

function fixture() {
  return {
    schemaVersion: 1,
    coverage: [...familyNames],
    game: { version: '0.0.0-adapter-test', changelist: 0, storefrontBuild: null },
    mechanicsRevision: '1',
    items: {
      Desc_TestOre_C: {
        form: 'solid',
        unit: 'item',
        resource: true,
        fuelEnergyMjPerUnit: null,
        sink: { kind: 'unknown' },
      },
      Desc_TestGas_C: {
        form: 'gas',
        unit: 'm3',
        resource: false,
        fuelEnergyMjPerUnit: null,
        sink: { kind: 'blocked' },
      },
    },
    recipes: {
      Recipe_TestConvert_C: {
        kind: 'craft',
        variant: 'unknown',
        content: 'base',
        cycleSeconds: 3,
        inputs: [{ itemId: 'Desc_TestOre_C', amount: 2 }],
        outputs: [
          { itemId: 'Desc_TestGas_C', amount: 0.5 },
          { itemId: 'Desc_TestOre_C', amount: 1 },
        ],
        stations: [
          { kind: 'hand', classId: 'BP_WorkBenchComponent_C' },
          { kind: 'machine', buildingId: 'Build_TestMachine_C' },
          { kind: 'machine', buildingId: 'Build_TestVariable_C' },
        ],
        availability: { kind: 'unknown' },
        variablePower: { constantMw: 50, spanMw: 100 },
      },
    },
    buildings: {
      Build_TestMachine_C: structuredClone(manufacturer),
      Build_TestVariable_C: {
        ...structuredClone(manufacturer),
        activePower: { kind: 'recipeVariable', clockExponent: 1.32, profile: 'unknown' },
      },
    },
    extraction: [],
    generators: [],
    schematics: {},
    transport: [],
  };
}

function seal<T extends object>(payload: T) {
  const keys = new Set<string>();
  JSON.stringify(payload, (key, value: unknown) => {
    if (key) keys.add(key);
    return value;
  });
  const hash = createHash('sha256')
    .update(JSON.stringify(payload, [...keys].sort()))
    .digest('hex');
  return { ...payload, datasetId: `sha256:${hash}` };
}

test('loads one operation per factory station and preserves gross flows and units', async () => {
  const result = await loadProductionDataset(seal(fixture()));
  assert.equal(result.ok, true);
  const [fixed, variable] = result.operations;
  assert.equal(result.operations.length, 2);
  assert.equal(fixed.baseCyclesPerMinute, 40);
  assert.deepEqual(fixed.inputs, [{ itemId: 'Desc_TestOre_C', amount: 2, unit: 'item' }]);
  assert.deepEqual(fixed.outputs, [
    { itemId: 'Desc_TestGas_C', amount: 0.5, unit: 'm3' },
    { itemId: 'Desc_TestOre_C', amount: 1, unit: 'item' },
  ]);
  assert.deepEqual(fixed.recipeAvailability, { kind: 'unknown' });
  assert.deepEqual(fixed.buildingAvailability, { kind: 'unknown' });
  assert.deepEqual(fixed.power, { kind: 'fixed', baseMw: 10, clockExponent: 1.32 });
  assert.deepEqual(variable.power, {
    kind: 'recipeVariable',
    clockExponent: 1.32,
    profile: 'unknown',
    constantMw: 50,
    spanMw: 100,
  });
});

test('exposes an input-free recipe and its capacity constraint', async () => {
  const input = fixture();
  input.recipes.Recipe_TestConvert_C.inputs = [];
  const result = await loadProductionDataset(seal(input));
  assert.equal(result.ok, true);
  assert.equal(
    result.operations.every(({ requiresCapacityBound }) => requiresCapacityBound),
    true,
  );
});

test('rejects bad identity, unsupported coverage, and unknown schema versions', async () => {
  const data = seal(fixture());
  for (const [input, code] of [
    [{ ...data, datasetId: `sha256:${'0'.repeat(64)}` }, 'dataset.id'],
    [{ ...data, coverage: [...data.coverage, 'items'] }, 'coverage.unsupported'],
    [{ ...data, schemaVersion: 2 }, 'schema.version'],
  ] as const) {
    const result = await loadProductionDataset(input);
    assert.equal(result.ok, false);
    assert.equal(result.diagnostics[0].code, code);
  }
});

test('reports bad references, duplicate stations and incorrect fluid units', async () => {
  const input = fixture();
  const recipe = input.recipes.Recipe_TestConvert_C;
  recipe.inputs[0].itemId = 'Desc_Missing_C';
  recipe.stations.push(recipe.stations[1]);
  recipe.stations.push({ kind: 'machine', buildingId: 'Build_Missing_C' });
  input.items.Desc_TestGas_C.unit = 'item';
  input.items.Desc_TestGas_C.sink.kind = 'unknown';
  const result = await loadProductionDataset(seal(input));
  assert.equal(result.ok, false);
  assert.deepEqual(result.diagnostics.map(({ code }) => code).sort(), [
    'item.sink',
    'item.unit',
    'recipe.duplicateStation',
    'reference.building',
    'reference.item',
  ]);
  assert.equal(
    result.diagnostics.find(({ code }) => code === 'reference.item')?.path,
    'recipes.Recipe_TestConvert_C.inputs[0].itemId',
  );
});

test('rejects numbers outside the normalizer’s current canonical range', async () => {
  const input = fixture();
  input.recipes.Recipe_TestConvert_C.outputs[0].amount = 1e-5;
  const result = await loadProductionDataset(seal(input));
  assert.equal(result.ok, false);
  assert.equal(result.diagnostics[0].path, 'recipes.Recipe_TestConvert_C.outputs.0.amount');
});

function resourceFixture() {
  const input = fixture();
  input.coverage.push('extraction', 'generators', 'construction', 'transport');
  const cost = { itemId: 'Desc_TestOre_C', amount: 2 };
  const miner = 'Build_TestMiner_C';
  const generator = 'Build_TestGenerator_C';
  const belt = 'Build_TestBelt_C';
  return {
    ...input,
    items: {
      ...input.items,
      Desc_TestOre_C: { ...input.items.Desc_TestOre_C, fuelEnergyMjPerUnit: 400 },
    },
    buildings: {
      ...input.buildings,
      [miner]: {
        ...manufacturer,
        roles: ['extractor'],
        manufacturingSpeed: null,
        construction: [{ recipeId: 'Recipe_TestBuildMiner_C', outputCount: 1, costs: [cost] }],
      },
      [generator]: {
        ...manufacturer,
        roles: ['generator'],
        manufacturingSpeed: null,
        activePower: { kind: 'fixed', baseMw: 0, clockExponent: 1.32 },
      },
      [belt]: { ...manufacturer, roles: ['logistics'], manufacturingSpeed: null },
    },
    extraction: [
      {
        buildingId: miner,
        clockOwner: miner,
        itemId: cost.itemId,
        placement: 'node',
        cycleSeconds: 3,
        outputPerCycle: 2,
        purityMultiplier: { impure: 0.5, normal: 1, pure: 2 },
      },
    ],
    generators: [
      {
        buildingId: generator,
        kind: 'fuel',
        basePowerMw: 80,
        dispatch: 'demandLimited',
        fuelModes: [
          { fuelItemId: cost.itemId, energyMjPerUnit: 400, supplementalPerMinuteAtBase: [], outputsPerFuelUnit: [] },
        ],
      },
    ],
    transport: [
      {
        buildingId: belt,
        kind: 'belt',
        nominalItemsPerMinute: 120,
        segmentCosts: [{ recipeId: 'Recipe_TestBuildBelt_C', metersPerSegment: 2, costs: [cost] }],
      },
    ],
  };
}

test('validates plant fuel modes, extraction, construction and transport as separate records', async () => {
  const payload = resourceFixture();
  const miner = 'Build_TestMiner_C';
  const belt = 'Build_TestBelt_C';
  const result = await loadProductionDataset(seal(payload));
  assert.ok(result.ok, result.ok ? undefined : JSON.stringify(result.diagnostics));
  assert.equal(result.operations.length, 2);
  assert.equal(result.extractionSources[0].baseOutputPerMinute, 40);
  assert.equal(result.extractionSources[0].unit, 'item');
  const plant = result.powerSources[0];
  assert.equal(plant.kind, 'fuel');
  assert.equal(plant.dispatch, 'demandLimited');
  assert.equal(plant.fuelModes[0].baseFuelPerMinute, 12);
  assert.equal(result.dataset.transport[0].segmentCosts?.[0].metersPerSegment, 2);
  assert.deepEqual(estimateTransportRun(result.dataset, { buildingId: belt, lengthMeters: 9 }), {
    kind: 'known',
    segments: 5,
    costs: [{ itemId: 'Desc_TestOre_C', amount: 10, unit: 'item' }],
  });
  const segments = [0, 0.4, 2.9, 3, 8.9].map((lengthMeters) => {
    const run = estimateTransportRun(result.dataset, { buildingId: belt, lengthMeters });
    return run.kind === 'known' ? run.segments : run.kind;
  });
  assert.deepEqual(segments, [0, 1, 1, 2, 4], 'nearest whole segment, halves up, at least one');
  assert.equal(result.dataset.buildings[miner].construction[0].recipeId, 'Recipe_TestBuildMiner_C');
  assert.equal(Object.hasOwn(result.dataset.recipes, 'Recipe_TestBuildMiner_C'), false);

  const unknownItem = structuredClone(payload);
  unknownItem.generators[0].fuelModes[0].fuelItemId = 'Desc_MissingFuel_C';
  const invalid = await loadProductionDataset(seal(unknownItem));
  assert.equal(invalid.ok, false);
  assert.equal(invalid.diagnostics[0].path, 'generators[0].fuelModes[0].fuelItemId');
});

test('rejects invalid datasets from independent PR review even with a matching dataset ID', async () => {
  const miner = 'Build_TestMiner_C';
  const belt = 'Build_TestBelt_C';
  const emptyFixedCost = resourceFixture();
  emptyFixedCost.buildings[miner].construction[0].costs = [];
  const emptySegmentCost = resourceFixture();
  emptySegmentCost.transport[0].segmentCosts[0].costs = [];
  const missingSegments = resourceFixture();
  const pipe = { buildingId: belt, kind: 'pipe', nominalM3PerMinute: 60 };
  const fixedPipeBill = resourceFixture();
  const pipeWithSegments = { ...pipe, segmentCosts: [] };
  const mismatchedFuel = resourceFixture();
  mismatchedFuel.generators[0].fuelModes[0].energyMjPerUnit = 500;
  const zeroManufacturer = resourceFixture();
  zeroManufacturer.buildings.Build_TestMachine_C.activePower.baseMw = 0;
  const zeroAugmenter = resourceFixture();

  for (const [input, code, path] of [
    [emptyFixedCost, 'schema.invalid', `buildings.${miner}.construction.0.costs`],
    [emptySegmentCost, 'schema.invalid', 'transport.0.segmentCosts.0.costs'],
    [{ ...missingSegments, transport: [pipe] }, 'schema.invalid', 'transport.0'],
    [
      {
        ...fixedPipeBill,
        buildings: {
          ...fixedPipeBill.buildings,
          [belt]: { ...fixedPipeBill.buildings[belt], construction: fixedPipeBill.buildings[miner].construction },
        },
        transport: [pipeWithSegments],
      },
      'construction.doubleCount',
      'transport[0]',
    ],
    [mismatchedFuel, 'generator.energy', 'generators[0].fuelModes[0].energyMjPerUnit'],
    [zeroManufacturer, 'building.power', 'buildings.Build_TestMachine_C.activePower.baseMw'],
    [
      {
        ...zeroAugmenter,
        generators: [
          {
            buildingId: 'Build_TestGenerator_C',
            kind: 'gridAugmenter',
            basePowerMw: 80,
            modes: [{ consumedPerMinute: [], gridBoostRatio: 0 }],
          },
        ],
      },
      'schema.invalid',
      'generators.0.modes.0.gridBoostRatio',
    ],
  ] as const) {
    const result = await loadProductionDataset(seal(input));
    assert.equal(result.ok, false, path);
    assert.equal(result.diagnostics[0].code, code, path);
    assert.equal(result.diagnostics[0].path, path);
    assert.equal(
      result.diagnostics.some((diagnostic) => diagnostic.code === 'dataset.id'),
      false,
      path,
    );
  }
});

test('preserves alternate prerequisites and reports missing schematic references', async () => {
  const input = fixture();
  input.coverage.push('schematics');
  const payload = {
    ...input,
    schematics: {
      Schematic_TestAlternate_C: {
        kind: 'hardDriveAlternate',
        tier: null,
        prerequisites: { kind: 'completed', schematicId: 'Schematic_Test-Milestone_C' },
        costs: [],
        unresolvedCosts: [{ classId: 'Desc_TestMissing_C', amount: null }],
        grantsRecipes: ['Recipe_TestConvert_C'],
        grantsSchematics: [],
        capabilities: [],
      },
      'Schematic_Test-Milestone_C': {
        kind: 'milestone',
        tier: 1,
        prerequisites: { kind: 'all', conditions: [] },
        costs: [],
        unresolvedCosts: [],
        grantsRecipes: [],
        grantsSchematics: [],
        capabilities: [],
      },
    },
  };
  const valid = await loadProductionDataset(seal(payload));
  assert.equal(valid.ok, true);
  assert.deepEqual(valid.dataset.schematics.Schematic_TestAlternate_C.prerequisites, {
    kind: 'completed',
    schematicId: 'Schematic_Test-Milestone_C',
  });
  assert.deepEqual(valid.dataset.schematics.Schematic_TestAlternate_C.unresolvedCosts, [
    { classId: 'Desc_TestMissing_C', amount: null },
  ]);
  assert.deepEqual(valid.operations[0].recipeAvailability, { kind: 'unknown' });
  delete (payload.schematics as Partial<typeof payload.schematics>)['Schematic_Test-Milestone_C'];
  const invalid = await loadProductionDataset(seal(payload));
  assert.equal(invalid.ok, false);
  assert.equal(invalid.diagnostics[0].path, 'schematics.Schematic_TestAlternate_C.prerequisites.schematicId');
});

test('eligible alternates stay locked until completed, then their automatic grants apply', async () => {
  const input = fixture();
  input.coverage.push('schematics');
  const alternateId = 'Schematic_TestAlternate_C';
  const followId = 'Schematic_TestFollow_C';
  const recipeId = 'Recipe_TestConvert_C';
  const common = {
    tier: null,
    prerequisites: { kind: 'all', conditions: [] },
    costs: [],
    unresolvedCosts: [],
    capabilities: [],
  };
  const payload = {
    ...input,
    recipes: {
      [recipeId]: {
        ...input.recipes.Recipe_TestConvert_C,
        availability: { kind: 'grant', schematicIds: [followId] },
      },
    },
    schematics: {
      [alternateId]: { ...common, kind: 'hardDriveAlternate', grantsRecipes: [], grantsSchematics: [followId] },
      [followId]: { ...common, kind: 'other', grantsRecipes: [recipeId], grantsSchematics: [alternateId] },
    },
  };
  const loaded = await loadProductionDataset(seal(payload));
  assert.equal(loaded.ok, true);
  const before = evaluateProgression(loaded.dataset, { completedSchematicIds: [] });
  assert.equal(before.ok, true);
  assert.equal(before.schematics?.[alternateId], 'eligible');
  assert.equal(before.recipes[recipeId], 'locked');
  const after = evaluateProgression(loaded.dataset, { completedSchematicIds: [alternateId] });
  assert.equal(after.ok, true);
  assert.deepEqual(after.completedWithGrants, [alternateId, followId]);
  assert.equal(after.recipes[recipeId], 'unlocked');
  assert.equal(after.buildings.Build_TestMachine_C, 'unknown');
});

const syntheticPath = process.env.FICSITOPS_SYNTHETIC_DATASET;
test('loads the synthetic fixture from the normalizer', { skip: !syntheticPath }, async () => {
  const result = await loadProductionDataset(JSON.parse(readFileSync(syntheticPath!, 'utf8')));
  assert.ok(result.ok, result.ok ? undefined : JSON.stringify(result.diagnostics));
  assert.equal(result.operations.length, result.dataset.coverage.includes('schematics') ? 13 : 7);
  assert.ok(result.operations.some(({ outputs }) => outputs.length > 1));
  assert.ok(result.operations.some(({ requiresCapacityBound }) => requiresCapacityBound));
  if (result.dataset.coverage.includes('schematics')) {
    const unresolved = Object.values(result.dataset.schematics).flatMap(({ unresolvedCosts }) => unresolvedCosts);
    assert.ok(unresolved.some(({ classId, amount }) => classId === 'Desc_SynthAbsent_C' && amount === 1));
    assert.ok(unresolved.some(({ classId, amount }) => classId === 'Desc_SynthAbsent_C' && amount === null));
  }
  if (result.dataset.coverage.includes('extraction')) {
    const satellite = result.extractionSources.find(({ placement }) => placement === 'wellSatellite');
    assert.equal(satellite?.clockOwner, 'Build_SynthPressurizer_C');
    assert.equal(satellite.baseOutputPerMinute, 30);
  }
  const sampleBelt = result.dataset.transport.find(({ buildingId }) => buildingId === 'Build_SynthBelt_C');
  if (sampleBelt?.segmentCosts?.length) {
    assert.deepEqual(estimateTransportRun(result.dataset, { buildingId: sampleBelt.buildingId, lengthMeters: 4 }), {
      kind: 'selectAlternative',
    });
    assert.deepEqual(
      estimateTransportRun(result.dataset, {
        buildingId: sampleBelt.buildingId,
        lengthMeters: 5,
        recipeId: 'Recipe_SynthBelt_C',
      }),
      { kind: 'known', segments: 2, costs: [{ itemId: 'Desc_SynthPlate_C', amount: 2, unit: 'item' }] },
    );
  }
});

const progressionPath = process.env.FICSITOPS_PROGRESSION_FIXTURE;
type ExpectedProgression = Omit<Extract<ReturnType<typeof evaluateProgression>, { ok: true }>, 'ok'> & {
  name: string;
  completed: string[];
};
test(
  'matches every schematic, recipe and building state from the normalizer fixture',
  {
    skip: !syntheticPath || !progressionPath,
  },
  async () => {
    const loaded = await loadProductionDataset(JSON.parse(readFileSync(syntheticPath!, 'utf8')));
    assert.ok(loaded.ok, loaded.ok ? undefined : JSON.stringify(loaded.diagnostics));
    const scenarios = JSON.parse(readFileSync(progressionPath!, 'utf8')) as ExpectedProgression[];
    assert.ok(scenarios.length);
    for (const { name, completed, ...expected } of scenarios) {
      const actual = evaluateProgression(loaded.dataset, { completedSchematicIds: completed });
      assert.deepEqual(actual, { ok: true, ...expected }, name);
    }
  },
);

const installedPath = process.env.FICSITOPS_INSTALLED_DATASET;
test('loads the locally generated 1.2.5.3 manufacturing bundle', { skip: !installedPath }, async () => {
  const result = await loadProductionDataset(JSON.parse(readFileSync(installedPath!, 'utf8')));
  assert.ok(result.ok, result.ok ? undefined : JSON.stringify(result.diagnostics));
  assert.equal(result.dataset.game.version, '1.2.5.3');
  assert.equal(result.dataset.game.changelist, 588266);
  assert.equal(result.operations.length, 291);
  const plate = result.operations.find(({ recipeId }) => recipeId === 'Recipe_IronPlate_C');
  assert.equal(plate?.baseCyclesPerMinute, 10);
  assert.equal(plate.outputs[0].amount, 2);
  const alumina = result.operations.find(({ recipeId }) => recipeId === 'Recipe_AluminaSolution_C');
  assert.deepEqual(
    alumina?.inputs.find(({ itemId }) => itemId === 'Desc_Water_C'),
    { itemId: 'Desc_Water_C', amount: 18, unit: 'm3' },
  );
  const quantum = result.operations.find(({ recipeId }) => recipeId === 'Recipe_QuantumEnergy_C');
  assert.equal(quantum?.requiresCapacityBound, true);
  if (result.dataset.coverage.includes('schematics')) {
    const schematics = Object.values(result.dataset.schematics);
    assert.equal(schematics.length, 574);
    assert.equal(schematics.filter(({ unresolvedCosts }) => unresolvedCosts.length > 0).length, 180);
    for (const [classId, expected] of [
      ['Desc_HardDrive_C', 5],
      ['Desc_ResourceSinkCoupon_C', 175],
    ] as const) {
      const actual = schematics.filter(({ unresolvedCosts }) =>
        unresolvedCosts.some((cost) => cost.classId === classId),
      ).length;
      assert.equal(actual, expected, `Affected schematics for ${classId}: expected ${expected}, got ${actual}`);
      assert.equal(Object.hasOwn(result.dataset.items, classId), false);
    }
  }
  if (result.dataset.coverage.includes('extraction')) {
    assert.equal(result.extractionSources.length, 35);
    const iron = result.extractionSources.find(
      ({ buildingId, itemId }) => buildingId === 'Build_MinerMk1_C' && itemId === 'Desc_OreIron_C',
    );
    assert.equal(iron?.baseOutputPerMinute, 60, 'Build_MinerMk1_C iron ore at normal purity, items/min');
    const water = result.extractionSources.find(({ placement }) => placement === 'waterBody');
    assert.equal(water?.baseOutputPerMinute, 120, 'Build_WaterPump_C water, m³/min');
    const well = result.extractionSources.find(({ placement }) => placement === 'wellSatellite');
    assert.equal(well?.clockOwner, 'Build_FrackingSmasher_C');
  }
  if (result.dataset.coverage.includes('generators')) {
    assert.equal(result.powerSources.length, 6);
    const nuclear = result.powerSources.find(({ buildingId }) => buildingId === 'Build_GeneratorNuclear_C');
    assert.equal(nuclear?.kind, 'fuel');
    const uranium = nuclear.fuelModes.find(({ fuelItemId }) => fuelItemId === 'Desc_NuclearFuelRod_C');
    assert.equal(uranium?.baseFuelPerMinute, 0.2, 'Uranium fuel rods/min at 100% clock');
    assert.deepEqual(uranium.supplementalPerMinuteAtBase, [{ itemId: 'Desc_Water_C', amount: 240 }]);
    assert.equal(uranium.outputsPerFuelUnit[0].amount * uranium.baseFuelPerMinute, 10, 'Uranium waste/min');
    const booster = result.powerSources.find(({ buildingId }) => buildingId === 'Build_AlienPowerBuilding_C');
    assert.equal(booster?.kind, 'gridAugmenter');
    assert.deepEqual(
      booster.modes.map(({ gridBoostRatio }) => gridBoostRatio),
      [0.1, 0.3],
    );
    const geothermal = result.powerSources.find(({ buildingId }) => buildingId === 'Build_GeneratorGeoThermal_C');
    assert.equal(geothermal?.kind, 'geothermal');
    assert.deepEqual(geothermal.baseRangesMw.normal, { min: 100, max: 300 });
  }
  if (result.dataset.coverage.includes('construction')) {
    const constructor = result.dataset.buildings.Build_ConstructorMk1_C.construction;
    assert.equal(constructor[0]?.recipeId, 'Recipe_ConstructorMk1_C');
    assert.equal(constructor[0].outputCount, 1);
    assert.equal(constructor[0].costs.length, 2);
    assert.equal(Object.hasOwn(result.dataset.recipes, constructor[0].recipeId), false);
  }
  if (result.dataset.coverage.includes('transport')) {
    assert.equal(result.dataset.transport.length, 16);
    const belt = result.dataset.transport.find(({ buildingId }) => buildingId === 'Build_ConveyorBeltMk6_C');
    assert.equal(belt?.kind, 'belt');
    assert.equal(belt.nominalItemsPerMinute, 1200);
    const pipe = result.dataset.transport.find(({ buildingId }) => buildingId === 'Build_PipelineMK2_C');
    assert.equal(pipe?.kind, 'pipe');
    assert.equal(pipe.nominalM3PerMinute, 600);
    if (result.dataset.transport.some((row) => row.segmentCosts !== undefined)) {
      const conveyorCosts = result.dataset.transport.filter((row) => row.kind !== 'pipe');
      assert.equal(conveyorCosts.length, 12);
      assert.ok(
        conveyorCosts.every(
          (row) => row.segmentCosts?.length && row.segmentCosts.every(({ metersPerSegment }) => metersPerSegment === 2),
        ),
      );
      assert.ok(
        result.dataset.transport
          .filter((row) => row.kind === 'pipe')
          .every(
            (row) =>
              row.segmentCosts?.length && row.segmentCosts.every(({ metersPerSegment }) => metersPerSegment === 4),
          ),
      );
      assert.ok(
        result.dataset.transport.every((row) => result.dataset.buildings[row.buildingId].construction.length === 0),
      );
      const beltId = 'Build_ConveyorBeltMk1_C';
      const liftId = 'Build_ConveyorLiftMk1_C';
      assert.deepEqual(estimateTransportRun(result.dataset, { buildingId: beltId, lengthMeters: 9 }), {
        kind: 'known',
        segments: 5,
        costs: [{ itemId: 'Desc_IronPlate_C', amount: 5, unit: 'item' }],
      });
      assert.deepEqual(estimateTransportRun(result.dataset, { buildingId: liftId, lengthMeters: 9 }), {
        kind: 'known',
        segments: 5,
        costs: [{ itemId: 'Desc_IronPlate_C', amount: 10, unit: 'item' }],
      });
      const shortRun = estimateTransportRun(result.dataset, { buildingId: beltId, lengthMeters: 3 });
      assert.equal(shortRun.kind, 'known');
      assert.equal(shortRun.costs[0].amount * 2, 4, 'Iron Plates for two separate 3 m Mk.1 belt runs');
      const pipeRun = estimateTransportRun(result.dataset, { buildingId: 'Build_Pipeline_C', lengthMeters: 9 });
      assert.deepEqual(pipeRun, {
        kind: 'known',
        segments: 2,
        costs: [{ itemId: 'Desc_CopperSheet_C', amount: 2, unit: 'item' }],
      });
    }
  }
});
