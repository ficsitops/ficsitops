import { coverage, datasetSchema, manufacturingCoverage, supportedCoverage } from './dataset-schema.ts';
import type { ManufacturingDatasetV1 } from './dataset-schema.ts';

type Recipe = ManufacturingDatasetV1['recipes'][string];
type Building = ManufacturingDatasetV1['buildings'][string];
type Item = ManufacturingDatasetV1['items'][string];
type Extraction = ManufacturingDatasetV1['extraction'][number];
type Generator = ManufacturingDatasetV1['generators'][number];
type FuelGenerator = Extract<Generator, { kind: 'fuel' }>;
type Coefficient = { itemId: string; amount: number; unit: Item['unit'] };
type OperationPower =
  | Extract<Building['activePower'], { kind: 'fixed' | 'unknown' }>
  | (Extract<Building['activePower'], { kind: 'recipeVariable' }> & NonNullable<Recipe['variablePower']>);

export type Operation = {
  recipeId: string;
  buildingId: string;
  content: Recipe['content'];
  variant: Recipe['variant'];
  recipeAvailability: Recipe['availability'];
  buildingAvailability: Building['availability'];
  baseCyclesPerMinute: number;
  inputs: readonly Coefficient[];
  outputs: readonly Coefficient[];
  requiresCapacityBound: boolean;
  partsCost?: boolean;
  clock: Building['clock'];
  amplification: Building['amplification'];
  power: OperationPower;
};

export type DatasetDiagnostic = { code: string; path: string; message: string };

type LoadResult =
  | {
      ok: true;
      dataset: ManufacturingDatasetV1;
      operations: readonly Operation[];
      extractionSources: readonly (Extraction & { unit: Item['unit']; baseOutputPerMinute: number })[];
      powerSources: readonly (
        | Exclude<Generator, FuelGenerator>
        | (Omit<FuelGenerator, 'fuelModes'> & {
            fuelModes: readonly (FuelGenerator['fuelModes'][number] & { baseFuelPerMinute: number })[];
          })
      )[];
    }
  | { ok: false; diagnostics: readonly DatasetDiagnostic[] };

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(object[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

async function matchesIdentity(dataset: ManufacturingDatasetV1): Promise<boolean> {
  const { datasetId, ...payload } = dataset;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical(payload)));
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return datasetId === `sha256:${hex}`;
}

function issues(dataset: ManufacturingDatasetV1): DatasetDiagnostic[] {
  const diagnostics: DatasetDiagnostic[] = [];
  function report(code: string, path: string, message: string) {
    diagnostics.push({ code, path, message });
  }
  function checkAmounts(amounts: Recipe['inputs'], path: string) {
    const seen = new Set<string>();
    for (const [index, { itemId }] of amounts.entries()) {
      const itemPath = `${path}[${index}].itemId`;
      if (!Object.hasOwn(dataset.items, itemId)) report('reference.item', itemPath, `Missing item ${itemId}`);
      if (seen.has(itemId)) report('amount.duplicateItem', itemPath, `Repeated item ${itemId}`);
      seen.add(itemId);
    }
  }
  function checkBuilding(id: string, role: Building['roles'][number], path: string) {
    const building = dataset.buildings[id];
    if (!building) report('reference.building', path, `Missing building ${id}`);
    else if (!building.roles.includes(role)) report('building.role', path, `Building ${id} needs role ${role}`);
    return building;
  }
  function checkSchematic(id: string, path: string) {
    if (!Object.hasOwn(dataset.schematics, id)) report('reference.schematic', path, `Missing schematic ${id}`);
  }
  function checkAvailability(availability: Recipe['availability'], path: string) {
    if (availability.kind === 'grant') {
      availability.schematicIds.forEach((id, index) => checkSchematic(id, `${path}.schematicIds[${index}]`));
    }
  }
  function checkDependency(dependency: ManufacturingDatasetV1['schematics'][string]['prerequisites'], path: string) {
    if (dependency.kind === 'completed') checkSchematic(dependency.schematicId, `${path}.schematicId`);
    if (dependency.kind === 'all' || dependency.kind === 'any') {
      dependency.conditions.forEach((condition, index) => checkDependency(condition, `${path}.conditions[${index}]`));
    }
  }
  for (const family of ['schematics', 'extraction', 'generators', 'transport'] as const) {
    if (!dataset.coverage.includes(family) && Object.keys(dataset[family]).length) {
      report('coverage.mismatch', family, `Records present without declared ${family} coverage`);
    }
  }
  for (const [id, schematic] of Object.entries(dataset.schematics)) {
    const path = `schematics.${id}`;
    checkDependency(schematic.prerequisites, `${path}.prerequisites`);
    schematic.grantsSchematics.forEach((grant, index) => checkSchematic(grant, `${path}.grantsSchematics[${index}]`));
    schematic.grantsRecipes.forEach((grant, index) => {
      if (!Object.hasOwn(dataset.recipes, grant)) {
        report('reference.recipe', `${path}.grantsRecipes[${index}]`, `Missing recipe ${grant}`);
      }
    });
    checkAmounts(schematic.costs, `${path}.costs`);
  }
  for (const [id, item] of Object.entries(dataset.items)) {
    const formUnit = item.form === 'solid' ? 'item' : 'm3';
    if (item.unit !== formUnit) report('item.unit', `items.${id}.unit`, `Expected ${formUnit}`);
    if (item.form !== 'solid' && item.sink.kind !== 'blocked') {
      report('item.sink', `items.${id}.sink`, 'Liquid and gas cannot enter the sink');
    }
  }
  for (const [id, building] of Object.entries(dataset.buildings)) {
    checkAvailability(building.availability, `buildings.${id}.availability`);
    if (building.roles.includes('manufacturer')) {
      if (building.manufacturingSpeed === null) {
        report('building.speed', `buildings.${id}.manufacturingSpeed`, 'Manufacturer needs a positive speed');
      }
      if (building.activePower.kind === 'fixed' && building.activePower.baseMw === 0) {
        report('building.power', `buildings.${id}.activePower.baseMw`, 'Fixed manufacturer draw must be positive');
      }
    }
    if (!dataset.coverage.includes('construction') && building.construction.length) {
      report(
        'coverage.mismatch',
        `buildings.${id}.construction`,
        'Costs present without declared construction coverage',
      );
    }
    const seenConstruction = new Set<string>();
    building.construction.forEach(({ recipeId, costs }, index) => {
      const path = `buildings.${id}.construction[${index}]`;
      if (seenConstruction.has(recipeId))
        report('construction.duplicate', `${path}.recipeId`, 'Repeated construction alternative');
      seenConstruction.add(recipeId);
      checkAmounts(costs, `${path}.costs`);
    });
    const clock = building.clock;
    if (clock.kind === 'adjustable') {
      const shardLimit = clock.withoutShardsMax + clock.incrementPerShard * clock.maxShards;
      if (clock.ratio.min > clock.withoutShardsMax || Math.abs(clock.ratio.max - shardLimit) > 1e-9) {
        report('building.clock', `buildings.${id}.clock`, 'Clock limits disagree with the shard configuration');
      }
    }
  }
  for (const [id, recipe] of Object.entries(dataset.recipes)) {
    const path = `recipes.${id}`;
    checkAvailability(recipe.availability, `${path}.availability`);
    checkAmounts(recipe.inputs, `${path}.inputs`);
    checkAmounts(recipe.outputs, `${path}.outputs`);
    const machines = recipe.stations.filter((station) => station.kind === 'machine');
    if (!machines.length) report('recipe.station', `${path}.stations`, 'Expected a manufacturing station');
    const seen = new Set<string>();
    for (const [index, station] of recipe.stations.entries()) {
      if (station.kind !== 'machine') continue;
      const stationPath = `${path}.stations[${index}].buildingId`;
      checkBuilding(station.buildingId, 'manufacturer', stationPath);
      if (seen.has(station.buildingId))
        report('recipe.duplicateStation', stationPath, 'Repeated manufacturing station');
      seen.add(station.buildingId);
    }
  }
  const extractionKeys = new Set<string>();
  dataset.extraction.forEach((row, index) => {
    const path = `extraction[${index}]`;
    checkBuilding(row.buildingId, 'extractor', `${path}.buildingId`);
    if (!Object.hasOwn(dataset.items, row.itemId))
      report('reference.item', `${path}.itemId`, `Missing item ${row.itemId}`);
    if (row.placement === 'wellSatellite') checkBuilding(row.clockOwner, 'wellController', `${path}.clockOwner`);
    else if (row.clockOwner !== row.buildingId)
      report('extraction.clockOwner', `${path}.clockOwner`, 'Extractor must own its own clock');
    if ((row.placement === 'waterBody') !== (row.purityMultiplier === null)) {
      report('extraction.purity', `${path}.purityMultiplier`, 'Purity applies only to node and well extraction');
    }
    const key = JSON.stringify([row.buildingId, row.itemId, row.placement]);
    if (extractionKeys.has(key)) report('extraction.duplicate', path, 'Repeated building, resource and placement');
    extractionKeys.add(key);
  });
  const generatorIds = new Set<string>();
  dataset.generators.forEach((generator, index) => {
    const path = `generators[${index}]`;
    checkBuilding(generator.buildingId, 'generator', `${path}.buildingId`);
    if (generatorIds.has(generator.buildingId)) report('generator.duplicate', path, 'Repeated generator');
    generatorIds.add(generator.buildingId);
    if (generator.kind === 'fuel') {
      const fuels = new Set<string>();
      generator.fuelModes.forEach((fuel, modeIndex) => {
        const modePath = `${path}.fuelModes[${modeIndex}]`;
        const fuelItem = dataset.items[fuel.fuelItemId];
        if (!fuelItem) {
          report('reference.item', `${modePath}.fuelItemId`, `Missing fuel ${fuel.fuelItemId}`);
        } else if (fuelItem.fuelEnergyMjPerUnit !== fuel.energyMjPerUnit) {
          report(
            'generator.energy',
            `${modePath}.energyMjPerUnit`,
            `Fuel ${fuel.fuelItemId} has ${fuelItem.fuelEnergyMjPerUnit ?? 'unknown'} MJ per ${fuelItem.unit}, got ${fuel.energyMjPerUnit}`,
          );
        }
        if (fuels.has(fuel.fuelItemId))
          report('generator.duplicateFuel', `${modePath}.fuelItemId`, 'Repeated fuel mode');
        fuels.add(fuel.fuelItemId);
        checkAmounts(fuel.supplementalPerMinuteAtBase, `${modePath}.supplementalPerMinuteAtBase`);
        checkAmounts(fuel.outputsPerFuelUnit, `${modePath}.outputsPerFuelUnit`);
      });
    } else if (generator.kind === 'geothermal') {
      for (const [purity, range] of Object.entries(generator.baseRangesMw)) {
        if (range.max < range.min)
          report('generator.range', `${path}.baseRangesMw.${purity}`, 'Maximum must reach minimum');
      }
    } else if (generator.kind === 'gridAugmenter') {
      generator.modes.forEach((mode, modeIndex) =>
        checkAmounts(mode.consumedPerMinute, `${path}.modes[${modeIndex}].consumedPerMinute`),
      );
    }
  });
  const transportIds = new Set<string>();
  dataset.transport.forEach((row, index) => {
    const path = `transport[${index}]`;
    const building = checkBuilding(row.buildingId, 'logistics', `${path}.buildingId`);
    if (transportIds.has(row.buildingId)) report('transport.duplicate', path, 'Repeated transport building');
    transportIds.add(row.buildingId);
    if (building?.construction.length) {
      report('construction.doubleCount', path, 'Length-dependent transport cannot also have fixed construction costs');
    }
    const alternatives = new Set<string>();
    row.segmentCosts.forEach(({ recipeId, costs }, index) => {
      const segmentPath = `${path}.segmentCosts[${index}]`;
      if (alternatives.has(recipeId))
        report('construction.duplicate', `${segmentPath}.recipeId`, 'Repeated segment alternative');
      alternatives.add(recipeId);
      checkAmounts(costs, `${segmentPath}.costs`);
    });
  });
  return diagnostics;
}

function makeOperations(dataset: ManufacturingDatasetV1): Operation[] {
  function coefficients(side: Recipe['inputs']): Coefficient[] {
    return side.map((amount) => ({ ...amount, unit: dataset.items[amount.itemId].unit }));
  }
  return Object.keys(dataset.recipes)
    .sort()
    .flatMap((recipeId) => {
      const recipe = dataset.recipes[recipeId];
      return recipe.stations.flatMap((station): Operation[] => {
        if (station.kind !== 'machine') return [];
        const building = dataset.buildings[station.buildingId];
        const activePower = building.activePower;
        const power =
          activePower.kind === 'recipeVariable'
            ? recipe.variablePower
              ? { ...activePower, ...recipe.variablePower }
              : { kind: 'unknown' as const }
            : activePower;
        return [
          {
            recipeId,
            buildingId: station.buildingId,
            content: recipe.content,
            variant: recipe.variant,
            recipeAvailability: recipe.availability,
            buildingAvailability: building.availability,
            baseCyclesPerMinute: (60 * building.manufacturingSpeed!) / recipe.cycleSeconds,
            inputs: coefficients(recipe.inputs),
            outputs: coefficients(recipe.outputs),
            requiresCapacityBound: recipe.inputs.length === 0,
            partsCost: recipe.partsCost === true,
            clock: building.clock,
            amplification: building.amplification,
            power,
          },
        ];
      });
    });
}

export async function loadProductionDataset(input: unknown): Promise<LoadResult> {
  const header = typeof input === 'object' && input !== null ? input : {};
  if (!('schemaVersion' in header) || header.schemaVersion !== 1) {
    return {
      ok: false,
      diagnostics: [{ code: 'schema.version', path: 'schemaVersion', message: 'Expected dataset schema version 1' }],
    };
  }
  if ('coverage' in header) {
    const declared = coverage.safeParse(header.coverage);
    if (declared.success) {
      const allowed = new Set<string>(supportedCoverage);
      const families = new Set(declared.data);
      if (
        families.size !== declared.data.length ||
        !manufacturingCoverage.every((family) => families.has(family)) ||
        declared.data.some((family) => !allowed.has(family))
      ) {
        return {
          ok: false,
          diagnostics: [
            {
              code: 'coverage.unsupported',
              path: 'coverage',
              message: 'Expected unique known families including items, automated recipes and manufacturers',
            },
          ],
        };
      }
    }
  }
  const parsed = datasetSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      diagnostics: parsed.error.issues.map((issue) => ({
        code: 'schema.invalid',
        path: issue.path.join('.'),
        message: issue.message,
      })),
    };
  }
  const diagnostics = issues(parsed.data);
  if (!(await matchesIdentity(parsed.data))) {
    diagnostics.push({ code: 'dataset.id', path: 'datasetId', message: 'Identity does not match the parsed dataset' });
  }
  if (diagnostics.length) return { ok: false, diagnostics };
  const dataset = parsed.data;
  return {
    ok: true,
    dataset,
    operations: makeOperations(dataset),
    extractionSources: dataset.extraction.map((row) => ({
      ...row,
      unit: dataset.items[row.itemId].unit,
      baseOutputPerMinute: (60 * row.outputPerCycle) / row.cycleSeconds,
    })),
    powerSources: dataset.generators.map((generator) =>
      generator.kind === 'fuel'
        ? {
            ...generator,
            fuelModes: generator.fuelModes.map((mode) => ({
              ...mode,
              baseFuelPerMinute: (60 * generator.basePowerMw) / mode.energyMjPerUnit,
            })),
          }
        : generator,
    ),
  };
}
