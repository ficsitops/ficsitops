import { evaluateProgression } from '../../../packages/solver/src/progression.ts';
import type { Loaded } from './game-data.ts';

type Kind = Loaded['dataset']['schematics'][string]['kind'];
export type UnlockChoice = { id: string; kind: Kind; tier: number | null };

export function unlockChoices({ dataset, operations }: Loaded): UnlockChoice[] {
  const { schematics } = dataset;
  const useful = new Set(
    [
      ...operations.flatMap(({ recipeAvailability, buildingAvailability }) => [
        recipeAvailability,
        buildingAvailability,
      ]),
      ...dataset.transport
        .filter(({ kind }) => kind !== 'lift')
        .map(({ buildingId }) => dataset.buildings[buildingId].availability),
      ...dataset.extraction
        .flatMap(({ buildingId, clockOwner }) => [buildingId, clockOwner ?? buildingId])
        .flatMap((id) => (dataset.buildings[id] ? [dataset.buildings[id].availability] : [])),
    ].flatMap((availability) => (availability.kind === 'grant' ? availability.schematicIds : [])),
  );
  for (let size = -1; size !== useful.size;) {
    size = useful.size;
    for (const [id, { grantsSchematics }] of Object.entries(schematics))
      if (grantsSchematics.some((granted) => useful.has(granted))) useful.add(id);
  }
  const comesWith = new Set(Object.values(schematics).flatMap(({ grantsSchematics }) => grantsSchematics));
  return [...useful]
    .filter((id) => !comesWith.has(id))
    .map((id) => ({ id, kind: schematics[id].kind, tier: schematics[id].tier }));
}

export function completeThroughTier(
  choices: readonly UnlockChoice[],
  completed: ReadonlySet<string>,
  tier: number,
): Set<string> {
  const next = new Set(completed);
  for (const choice of choices) {
    if (choice.kind !== 'milestone' && choice.kind !== 'tutorial') continue;
    if ((choice.tier ?? 0) <= tier) next.add(choice.id);
    else next.delete(choice.id);
  }
  return next;
}

export function unlockedParts({ dataset, operations }: Loaded, completed: ReadonlySet<string>) {
  const progress = evaluateProgression(dataset, { completedSchematicIds: [...completed] });
  if (!progress.ok) throw new Error(progress.diagnostics[0].message);
  const pick = (ids: readonly string[], states: Readonly<Record<string, string>>) =>
    new Set(ids.filter((id) => states[id] === 'unlocked'));
  return {
    recipes: pick(
      operations.map(({ recipeId }) => recipeId),
      progress.recipes,
    ),
    buildings: pick(
      operations.map(({ buildingId }) => buildingId),
      progress.buildings,
    ),
    capabilities: new Set(progress.completedWithGrants.flatMap((id) => dataset.schematics[id]?.capabilities ?? [])),
  };
}

export function unlockContents({ dataset }: Loaded) {
  const gives = new Map<string, { recipes: string[]; buildings: string[]; capabilities: string[] }>();
  const of = (id: string) =>
    gives.get(id) ?? (gives.set(id, { recipes: [], buildings: [], capabilities: [] }), gives.get(id)!);
  for (const [id, { availability }] of Object.entries(dataset.recipes)) {
    if (availability.kind === 'grant')
      for (const schematic of availability.schematicIds) of(schematic).recipes.push(id);
  }
  for (const [id, { availability }] of Object.entries(dataset.buildings)) {
    if (availability.kind === 'grant')
      for (const schematic of availability.schematicIds) of(schematic).buildings.push(id);
  }
  for (const [id, { capabilities }] of Object.entries(dataset.schematics)) of(id).capabilities.push(...capabilities);
  return gives;
}
