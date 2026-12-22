# Game data contract

Compatibility target: Satisfactory 1.2.5.3 (CL 588266), vanilla base game, default cost multipliers. The [normalizer findings](#findings-from-the-first-normalizer) list the changes made since the first version.

## Version and identity

- `schemaVersion` describes the wire format. Bump it for incompatible changes and explicitly reject unsupported versions at the load boundary.
- `datasetId` identifies the exact canonical planning payload, including mechanics revision and source build. Compute it over the payload excluding the ID itself. Source-file hashes and localized text belong in the extraction report and locale bundles. A text-only change within a build preserves planning identity. A change of source build creates a new ID even when a semantic diff shows identical mechanics.
- Use exact, case-sensitive generated class names, including `_C`, as opaque base-game IDs. Index short names against native groups and any available object paths. Fail on ambiguous IDs or references. Keep verified renames in a version-to-version migration table. Saved plans pin `datasetId`, settings and entity IDs. Rebase only after reporting changed and missing entities.
- Publish an optional locale bundle keyed by entity ID and dataset ID, subject to clearance for display names. Machine roles, availability and flow eligibility have no dependency on localized text. The bundle is `{ datasetId, locale, names }`, where `names` maps an entity ID to its display name. `locale` comes from the export file name inside an install. A loose export needs `--locale`, because its file name may not say. An entity can have no name, so show its ID instead. Discard the bundle when its `datasetId` differs from the loaded dataset.

## Proposed TypeScript wire types

```ts
type ItemId = string;
type RecipeId = string;
type BuildingId = string;
type SchematicId = string;
type Amount = { itemId: ItemId; amount: number };
type Range = { min: number; max: number };
type Purity = 'impure' | 'normal' | 'pure';
type PurityValues = Readonly<Record<Purity, number>>;
type Form = 'solid' | 'liquid' | 'gas';
type Family =
  | 'items'
  | 'recipes.automated'
  | 'buildings.manufacturers'
  | 'extraction'
  | 'generators'
  | 'schematics'
  | 'transport'
  | 'construction';
type Availability = { kind: 'always' | 'unknown' } | { kind: 'grant'; schematicIds: readonly SchematicId[] };
type Dependency =
  | { kind: 'completed'; schematicId: SchematicId }
  | { kind: 'all' | 'any'; conditions: readonly Dependency[] }
  | { kind: 'unknown'; diagnosticCode: string };
type Item = {
  form: Form;
  unit: 'item' | 'm3';
  resource: boolean;
  fuelEnergyMjPerUnit: number | null;
  sink: { kind: 'allowed'; points: number } | { kind: 'blocked' | 'unknown' };
};
type Station =
  | { kind: 'machine'; buildingId: BuildingId }
  | { kind: 'hand' | 'equipmentWorkshop' | 'buildGun' | 'unsupported'; classId: string };
type Recipe = {
  kind: 'craft' | 'construction' | 'customization' | 'unclassified';
  variant: 'standard' | 'alternate' | 'unknown';
  content: 'base' | 'seasonal' | 'dlc' | 'unknown';
  cycleSeconds: number | null;
  inputs: readonly Amount[];
  outputs: readonly Amount[];
  stations: readonly Station[];
  availability: Availability;
  variablePower: { constantMw: number; spanMw: number } | null;
};
type ClockRule =
  | { kind: 'fixed'; ratio: 1 }
  | { kind: 'adjustable'; ratio: Range; withoutShardsMax: number; incrementPerShard: number; maxShards: number }
  | { kind: 'unknown' };
type Amplification =
  { kind: 'none' | 'unknown' } | { kind: 'output'; slots: number; incrementPerSlot: number; powerExponent: number };
type Building = {
  roles: readonly ('manufacturer' | 'extractor' | 'wellController' | 'generator' | 'sink' | 'logistics' | 'other')[];
  descriptorId: string | null;
  construction: readonly { recipeId: RecipeId; outputCount: number; costs: readonly Amount[] }[];
  availability: Availability;
  manufacturingSpeed: number | null;
  clock: ClockRule;
  amplification: Amplification;
  activePower:
    | { kind: 'fixed'; baseMw: number; clockExponent: number }
    | { kind: 'recipeVariable'; clockExponent: number; profile: 'linearRamp' | 'stepSequence' | 'unknown' }
    | { kind: 'unknown' };
};
type Extraction = {
  buildingId: BuildingId;
  placement: 'node' | 'waterBody' | 'wellSatellite';
  itemId: ItemId;
  outputPerCycle: number;
  cycleSeconds: number;
  purityMultiplier: PurityValues | null;
  clockOwner: BuildingId;
};
type FuelMode = {
  fuelItemId: ItemId;
  energyMjPerUnit: number;
  supplementalPerMinuteAtBase: readonly Amount[];
  outputsPerFuelUnit: readonly Amount[];
};
type Generator = {
  buildingId: BuildingId;
} & (
  | { kind: 'fuel'; basePowerMw: number; fuelModes: readonly FuelMode[]; dispatch: 'demandLimited' | 'nameplate' }
  | { kind: 'geothermal'; baseRangesMw: Readonly<Record<Purity, Range>> }
  | {
      kind: 'gridAugmenter';
      basePowerMw: number;
      modes: readonly { consumedPerMinute: readonly Amount[]; gridBoostRatio: number }[];
    }
  | { kind: 'unsupported'; diagnosticCode: string }
);
type Schematic = {
  kind: 'milestone' | 'mam' | 'hardDriveAlternate' | 'tutorial' | 'shop' | 'other';
  tier: number | null;
  prerequisites: Dependency;
  costs: readonly Amount[];
  unresolvedCosts: readonly { classId: string; amount: number | null }[];
  grantsRecipes: readonly RecipeId[];
  grantsSchematics: readonly SchematicId[];
  capabilities: readonly ('overclock' | 'amplification')[];
};
type Transport = {
  buildingId: BuildingId;
  segmentCosts: readonly { recipeId: RecipeId; metersPerSegment: number; costs: readonly Amount[] }[];
} & ({ kind: 'belt' | 'lift'; nominalItemsPerMinute: number } | { kind: 'pipe'; nominalM3PerMinute: number });
export type GameDatasetV1 = {
  schemaVersion: 1;
  datasetId: string;
  coverage: readonly Family[];
  game: { version: string; changelist: number; storefrontBuild: string | null };
  mechanicsRevision: string;
  items: Readonly<Record<ItemId, Item>>;
  recipes: Readonly<Record<RecipeId, Recipe>>;
  buildings: Readonly<Record<BuildingId, Building>>;
  extraction: readonly Extraction[];
  generators: readonly Generator[];
  schematics: Readonly<Record<SchematicId, Schematic>>;
  transport: readonly Transport[];
};
```

All quantities are finite. Recipe amounts are positive per cycle. A recipe has at least one output and may have no inputs. Normalize solids to count and liquids and gases to m³. A solver-ready machine variant requires a positive factory duration and manufacturing speed. Construction output count is a positive integer. See [construction costs](#construction-costs). Shop prices and progression costs have their own accounting. Electricity uses MW or MJ as named. Preserve known zeroes and use `null` where the field allows unresolved or inapplicable facts. Variable-power constants describe the base case. Retain both endpoints through reporting and add an average where the profile supports it.

Runtime validation enforces scoped IDs, units by form, numeric constraints, reference resolution, known enum values, uniqueness of building/resource placement rules and availability references. The loader returns diagnostics with stable codes, record IDs and field paths. Unsupported placements, progression conditions and power models must be visible. Missing recipe or extraction coefficients exclude affected operations from a verified solve. Unknown power excludes a power-constrained solve for affected operations. Detect new solver-relevant export fields or records during extraction and require a reviewed mapping or exclusion.

## Findings from the first normalizer

These changes came from running the [normalizer](GAME_DATA.md#normalizer) on 1.2.5.3.

1. **`coverage` is new.** An empty `generators` array could mean "none exist" or "not extracted yet". `coverage` lists the extracted families. Treat anything outside it as unknown. The first bundle covers `items`, `recipes.automated` and `buildings.manufacturers`. `construction` stays empty until Build Gun recipes are covered. The second bundle adds `schematics`, described [below](#unlocks-and-alternates).
2. **Recipes can have no inputs.** `Recipe_QuantumEnergy_C` consumes only power. Material balance alone leaves it unlimited, so an enabled operation without inputs needs a cap in the plan: either `maxOperationCyclesPerMinute` or a machine limit. The solver reports `operation.capacityRequired` when neither is set, and a cap of zero disables the operation. The cap is not part of the dataset.
3. **Fluids are never sinkable.** The export gives fluids non-zero sink points. The normalizer emits `blocked` for every liquid and gas. Solids with zero or absent points are `unknown`.
4. **Exported slot counts can be unused.** When `mOverridePotentialShardSlots` or `mOverrideProductionShardSlotSize` is false, the game uses a default from `FGBuildableSubsystem`, which the export omits. The normalizer applies 3 shard slots and 1 Somersloop slot, and lists each use as an assumption in the report.
5. **Variable power depends on the station.** Two recipes on fixed-power machines carry leftover variable-power values. `variablePower` is null unless a station supports it.
6. **`datasetId` is `sha256:` plus the hash of canonical JSON.** Canonical JSON is UTF-8 with object keys sorted, no whitespace, array order preserved, and numbers spelled as `JSON.stringify` spells them. Numbers must be finite. Integers must be in the safe range, and other values must have a magnitude of at least 0.0001. Sorting keys and calling `JSON.stringify` in JavaScript reproduces the ID.

## Unlocks and alternates

The normalizer now fills `schematics`, `availability` and `variant`.

**Eligible and selected are separate facts.** `prerequisites` on a schematic says when a player may choose it. `availability` on a recipe or building names the schematics that unlock it once completed. A player's completed and selected schematics belong in the plan request. An alternate whose prerequisites are met stays locked until its own schematic is in that list.

- **Automatic grants.** Completing a schematic also completes everything in its `grantsSchematics`. Apply this repeatedly before checking availability.
- **Conditional grants.** Some grants also require the target's prerequisites. They are left out of `grantsSchematics`, so the target becomes eligible but is never completed automatically. All 53 cases are cosmetic and unlock no planning recipe. The report lists them as `schematic.conditionalGrant`.
- **Unresolved costs.** `costs` holds only known items. `unresolvedCosts` holds costs whose class the export does not define as an item, with the exported amount or null. Its unit is unknown. When the list is not empty, the total cost is incomplete and must be shown that way. It does not affect eligibility or completion. On 1.2.5.3 it covers 180 schematics: 175 cost FICSIT Coupons and 5 cost a Hard Drive.
- **Unknown conditions.** `all` with an unmet condition is false even if another is `unknown`. `any` with a met condition is true. Otherwise an `unknown` condition makes the result unknown. An empty `all` is met.
- **Variant.** A recipe is an `alternate` when every unlock route passes through a Hard Drive alternate. A recipe that research can also unlock is `standard`, even if its class name contains `Alternate`.
- **Starting recipes.** The three recipes given at the start of a game are `always`.
- **Granted-only schematics.** A schematic of kind `other` that is granted by others lists those granters as an `any` prerequisite.
- **Tier.** `tier` is set for milestones and tutorials. It is null elsewhere because the export uses it only for grouping.

`tools/extract-game-data/progression.py` implements these rules for reference. `tests/fixtures/synthetic/progression.json` lists player states with the expected result for every schematic, recipe and building.

### Known limits

The export does not list the tier requirement for milestones or the research tree for the MAM. Their prerequisites are `unknown`, with codes `schematic.tierGate` and `schematic.researchTree`. This does not affect recipe unlocks, and all 109 Hard Drive alternates are fully known. It matters only if the planner should suggest the next milestone or research.

## Extraction and generators

These families use the existing types without changes. When `extraction` or `generators` is covered, `buildings` also holds the machines they refer to.

- **Extraction rows.** There is one row per building and resource. The rate on a normal node at base clock is `60 × outputPerCycle / cycleSeconds`. Multiply it by the purity multiplier and the clock.
- **Resource wells.** A satellite has its own row, draws no power and has an `unknown` clock. Use the clock and power of its `clockOwner`, the pressurizer, and count that power once per well.
- **Fuel generators.** Fuel per minute is `60 × basePowerMw × clock / energyMjPerUnit`. Supplemental water is a rate at base clock, so scale it by the clock. Waste is per unit of fuel burned.
- **Dispatch.** Only the Biomass Burner is `demandLimited`. The others burn at full rate whatever the demand.
- **Variable power.** While running, both `linearRamp` and `stepSequence` average the midpoint of their range, apart from the game's 0.1 MW floor. `unknown` has no known average.
- **Geothermal.** Output swings across the given range over a minute. The average is the midpoint.
- **Power augmenter.** Each mode's `gridBoostRatio` is the full boost in that mode, so fueled is 0.3 and not an extra 0.3 on top of 0.1.

## Construction costs

Build Gun recipes stay out of `recipes`, and each building carries its own costs.

- **`recipeId`** is the exact source class ID. It is opaque, unique within a building, and does not appear in `recipes`.
- **`costs`** is the one-time bill for one build, which gives `outputCount` buildings. Amounts use each item's canonical unit.
- **Several rows** are alternatives. Require an explicit choice before totaling.
- **No rows** means the cost is unknown, never free. The report gives the reason.

## Transport

One row per belt, lift and pipe gives its nominal capacity: items/min for belts and lifts, m³/min for pipes. Their buildings have the `logistics` role, draw no power and have a fixed clock. Pumps, valves and junctions are not covered.

### Cost by length

- **Bill per run.** Use `max(1, round(lengthMeters / metersPerSegment)) × costs` for each physical run, with halves rounded up, then add the runs together. The game code does this in `AFGBuildable::GetCostMultiplierForLength`. A run of zero length costs nothing. The plan supplies the lengths. Never apply this to logical allocations.
- **Several rows** are alternatives. Require an explicit choice before totaling.
- **No rows** means the cost is unknown, never free.
- **No double counting.** `Building.construction` is always empty for belts, lifts and pipes.

Belts and lifts use 2 m segments and pipes use 4 m. See [game files](GAME_FILES.md#rounding-and-cost-multipliers) for the source. Supports are separate buildings and are not included.

## Solver adapter

- Construct a distinct operation for each eligible `(recipeId, buildingId)` pair. Treat item flows as vectors with one row per item ID. For a column measured in cycles/min, the coefficients are signed per-cycle amounts. With configured amplification, multiply output coefficients only. Multiple producers for the same item stay distinct.
- Gate recipe unlocks and building unlocks independently. A grant from any listed completed schematic suffices for that recipe or building. Store schematic prerequisites as an expression tree and record the selected alternate separately from its eligibility. Explicit sandbox availability belongs in the solve request.
- Convert cycles/min to machine equivalents with `cyclesPerMinute / (60 × manufacturingSpeed / cycleSeconds × clockRatio)`. Clock and amplification choices can be fixed inputs to a linear model. Optimize discrete configurations separately or via explicitly modeled integer choices. Power and one-time construction accounting consume the realized configuration. Preserve idle versus active operation assumptions.
- Create extraction source columns with an explicit placement and optional capacity based on supplied geography/purity. Well satellites share the controller clock and allocate controller power once per well. An absent capacity or unknown location is represented in plan settings, with the resulting assumption visible.
- Generator columns consume fuel and supplemental inputs and emit every modeled waste product. Use an explicit sink column for allowed goods and report net supply used, spare capacity, exports, storage or unresolved waste by item. Keep cyclic and co-product balances simultaneous. Validate each item residual with solver-defined absolute and relative tolerances expressed in that item's unit.
- Keep source hashes, parser revision, field-level overrides, unsupported-record diagnostics and semantic diff in a local extraction report. Model dataset and request validation independently of the UI. See [mechanics](GAME_MECHANICS.md) for equations and [extraction](GAME_DATA.md) for acceptance gates.
