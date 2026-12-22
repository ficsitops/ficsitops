import { z } from 'zod';

export const manufacturingCoverage = ['items', 'recipes.automated', 'buildings.manufacturers'] as const;
export const supportedCoverage = [
  ...manufacturingCoverage,
  'schematics',
  'extraction',
  'generators',
  'construction',
  'transport',
] as const;
export const coverage = z.array(z.enum(supportedCoverage));

const classId = z.string().min(3).endsWith('_C');
const canonical = (value: number) => (Number.isInteger(value) ? Number.isSafeInteger(value) : Math.abs(value) >= 1e-4);
const positive = z.number().positive().refine(canonical, 'Outside the current canonical number range');
const nonnegative = z.number().nonnegative().refine(canonical, 'Outside the current canonical number range');
const availability = z.union([
  z.strictObject({ kind: z.enum(['always', 'unknown']) }),
  z.strictObject({ kind: z.literal('grant'), schematicIds: z.array(classId).min(1) }),
]);
const amount = z.strictObject({ itemId: classId, amount: positive });
const construction = z.strictObject({
  recipeId: classId,
  outputCount: z.int().positive(),
  costs: z.array(amount).min(1),
});
const item = z.strictObject({
  form: z.enum(['solid', 'liquid', 'gas']),
  unit: z.enum(['item', 'm3']),
  resource: z.boolean(),
  fuelEnergyMjPerUnit: nonnegative.nullable(),
  sink: z.union([
    z.strictObject({ kind: z.literal('allowed'), points: positive }),
    z.strictObject({ kind: z.enum(['blocked', 'unknown']) }),
  ]),
  stackSize: positive.optional(),
});
const station = z.union([
  z.strictObject({ kind: z.literal('machine'), buildingId: classId }),
  z.strictObject({
    kind: z.enum(['hand', 'equipmentWorkshop', 'buildGun', 'unsupported']),
    classId: z.string().min(1),
  }),
]);
const recipe = z.strictObject({
  kind: z.literal('craft'),
  variant: z.enum(['standard', 'alternate', 'unknown']),
  content: z.enum(['base', 'seasonal', 'dlc', 'unknown']),
  cycleSeconds: positive,
  inputs: z.array(amount),
  outputs: z.array(amount).min(1),
  stations: z.array(station).min(1),
  availability,
  variablePower: z.strictObject({ constantMw: nonnegative, spanMw: nonnegative }).nullable(),
  partsCost: z.literal(true).optional(),
});
const clock = z.union([
  z.strictObject({ kind: z.literal('fixed'), ratio: z.literal(1) }),
  z.strictObject({
    kind: z.literal('adjustable'),
    ratio: z.strictObject({ min: positive, max: positive }),
    withoutShardsMax: positive,
    incrementPerShard: nonnegative,
    maxShards: z.int().nonnegative(),
  }),
  z.strictObject({ kind: z.literal('unknown') }),
]);
const amplification = z.union([
  z.strictObject({ kind: z.enum(['none', 'unknown']) }),
  z.strictObject({
    kind: z.literal('output'),
    slots: z.int().positive(),
    incrementPerSlot: positive,
    powerExponent: positive,
  }),
]);
const activePower = z.union([
  z.strictObject({ kind: z.literal('fixed'), baseMw: nonnegative, clockExponent: positive }),
  z.strictObject({
    kind: z.literal('recipeVariable'),
    clockExponent: positive,
    profile: z.enum(['linearRamp', 'stepSequence', 'unknown']),
  }),
  z.strictObject({ kind: z.literal('unknown') }),
]);
const building = z.strictObject({
  roles: z
    .array(z.enum(['manufacturer', 'extractor', 'wellController', 'generator', 'sink', 'logistics', 'other']))
    .min(1),
  descriptorId: classId.nullable(),
  construction: z.array(construction),
  availability,
  manufacturingSpeed: positive.nullable(),
  clock,
  amplification,
  activePower,
});
type Dependency =
  | { kind: 'completed'; schematicId: string }
  | { kind: 'all' | 'any'; conditions: Dependency[] }
  | { kind: 'unknown'; diagnosticCode: string };
const dependency: z.ZodType<Dependency> = z.lazy(() =>
  z.union([
    z.strictObject({ kind: z.literal('completed'), schematicId: classId }),
    z.strictObject({ kind: z.enum(['all', 'any']), conditions: z.array(dependency) }),
    z.strictObject({ kind: z.literal('unknown'), diagnosticCode: z.string().min(1) }),
  ]),
);
const schematic = z.strictObject({
  kind: z.enum(['milestone', 'mam', 'hardDriveAlternate', 'tutorial', 'shop', 'other']),
  tier: z.int().nonnegative().nullable(),
  prerequisites: dependency,
  costs: z.array(amount),
  unresolvedCosts: z.array(z.strictObject({ classId, amount: positive.nullable() })),
  grantsRecipes: z.array(classId),
  grantsSchematics: z.array(classId),
  capabilities: z.array(z.enum(['overclock', 'amplification'])),
});
const purity = z.enum(['impure', 'normal', 'pure']);
const extraction = z.strictObject({
  buildingId: classId,
  clockOwner: classId,
  itemId: classId,
  outputPerCycle: positive,
  cycleSeconds: positive,
  placement: z.enum(['node', 'waterBody', 'wellSatellite']),
  purityMultiplier: z.record(purity, positive).nullable(),
});
const fuelMode = z.strictObject({
  fuelItemId: classId,
  energyMjPerUnit: positive,
  supplementalPerMinuteAtBase: z.array(amount),
  outputsPerFuelUnit: z.array(amount),
});
const generator = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('fuel'),
    buildingId: classId,
    basePowerMw: positive,
    dispatch: z.enum(['demandLimited', 'nameplate']),
    fuelModes: z.array(fuelMode).min(1),
  }),
  z.strictObject({
    kind: z.literal('geothermal'),
    buildingId: classId,
    baseRangesMw: z.record(purity, z.strictObject({ min: nonnegative, max: positive })),
  }),
  z.strictObject({
    kind: z.literal('gridAugmenter'),
    buildingId: classId,
    basePowerMw: nonnegative,
    modes: z.array(z.strictObject({ consumedPerMinute: z.array(amount), gridBoostRatio: positive })).min(1),
  }),
  z.strictObject({ kind: z.literal('unsupported'), buildingId: classId, diagnosticCode: z.string().min(1) }),
]);
const segmentCosts = z.array(
  z.strictObject({ recipeId: classId, metersPerSegment: positive, costs: z.array(amount).min(1) }),
);
const transportFields = { buildingId: classId, segmentCosts };
const transport = z.union([
  z.strictObject({ ...transportFields, kind: z.enum(['belt', 'lift']), nominalItemsPerMinute: positive }),
  z.strictObject({ ...transportFields, kind: z.literal('pipe'), nominalM3PerMinute: positive }),
]);

export const datasetSchema = z.strictObject({
  schemaVersion: z.literal(1),
  datasetId: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  coverage,
  game: z.strictObject({
    version: z.string().min(1),
    changelist: z.int().nonnegative(),
    storefrontBuild: z.string().regex(/^\d+$/).nullable(),
  }),
  mechanicsRevision: z.string().min(1),
  items: z.record(classId, item),
  recipes: z.record(classId, recipe),
  buildings: z.record(classId, building),
  extraction: z.array(extraction),
  generators: z.array(generator),
  schematics: z.record(classId, schematic),
  transport: z.array(transport),
});

export type ManufacturingDatasetV1 = z.infer<typeof datasetSchema>;
