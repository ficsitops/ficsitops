import type { ManufacturingDatasetV1 } from './dataset-schema.ts';
import type { DatasetDiagnostic } from './load-dataset.ts';

type Schematic = ManufacturingDatasetV1['schematics'][string];
type Availability = ManufacturingDatasetV1['recipes'][string]['availability'];
type UnlockState = 'unlocked' | 'locked' | 'unknown';
type SchematicState = 'completed' | 'eligible' | 'blocked' | 'unknown';

export type ProgressionRequest = {
  completedSchematicIds: readonly string[];
};

type ProgressionResult =
  | { ok: false; diagnostics: readonly DatasetDiagnostic[] }
  | {
      ok: true;
      completedWithGrants: readonly string[];
      schematics: Readonly<Record<string, SchematicState>> | null;
      recipes: Readonly<Record<string, UnlockState>>;
      buildings: Readonly<Record<string, UnlockState>>;
    };

function prerequisitesMet(dependency: Schematic['prerequisites'], completed: ReadonlySet<string>): boolean | null {
  if (dependency.kind === 'completed') return completed.has(dependency.schematicId);
  if (dependency.kind === 'unknown') return null;
  const decisive = dependency.kind === 'any';
  let unknown = false;
  for (const condition of dependency.conditions) {
    const result = prerequisitesMet(condition, completed);
    if (result === decisive) return decisive;
    if (result === null) unknown = true;
  }
  return unknown ? null : !decisive;
}

function unlockState(availability: Availability, completed: ReadonlySet<string>): UnlockState {
  if (availability.kind === 'always') return 'unlocked';
  if (availability.kind === 'grant')
    return availability.schematicIds.some((id) => completed.has(id)) ? 'unlocked' : 'locked';
  return 'unknown';
}

export function evaluateProgression(dataset: ManufacturingDatasetV1, request: ProgressionRequest): ProgressionResult {
  const diagnostics: DatasetDiagnostic[] = [];
  for (const [index, id] of request.completedSchematicIds.entries()) {
    if (!Object.hasOwn(dataset.schematics, id))
      diagnostics.push({
        code: 'plan.schematic',
        path: `completedSchematicIds[${index}]`,
        message: `Schematic ${id} is unavailable in this dataset`,
      });
  }
  if (diagnostics.length) return { ok: false, diagnostics };

  const completed = new Set(request.completedSchematicIds);
  for (const id of completed) {
    for (const granted of dataset.schematics[id].grantsSchematics) completed.add(granted);
  }
  const schematics = dataset.coverage.includes('schematics')
    ? Object.fromEntries(
        Object.entries(dataset.schematics).map(([id, schematic]): [string, SchematicState] => {
          if (completed.has(id)) return [id, 'completed'];
          const met = prerequisitesMet(schematic.prerequisites, completed);
          return [id, met === null ? 'unknown' : met ? 'eligible' : 'blocked'];
        }),
      )
    : null;
  return {
    ok: true,
    completedWithGrants: [...completed].sort(),
    schematics,
    recipes: Object.fromEntries(
      Object.entries(dataset.recipes).map(([id, recipe]) => [id, unlockState(recipe.availability, completed)]),
    ),
    buildings: Object.fromEntries(
      Object.entries(dataset.buildings).map(([id, building]) => [id, unlockState(building.availability, completed)]),
    ),
  };
}
