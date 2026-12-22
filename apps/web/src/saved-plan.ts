import { z } from 'zod';
import { builtKey, recipeOfKey, type Built } from './build-progress.ts';
import { defaultDraft, newRow, plannableRecipes, type Loaded, type PlanDraft, type RateRow } from './game-data.ts';
import { tidySaved } from './goal-rates.ts';
import { defaultLogistics, purities } from './logistics.ts';

const extraction = z.strictObject({
  miner: z.string().optional(),
  purity: z.enum(purities).optional(),
  clock: z.number().min(0.01).max(2.5).optional(),
});
const rows = z.array(z.strictObject({ itemId: z.string(), rate: z.string(), why: z.string().max(300).optional() }));
export const planFileSchema = z.strictObject({
  format: z.literal('ficsitops-plan'),
  version: z.literal(1),
  datasetId: z.string(),
  gameVersion: z.string(),
  name: z.string().max(100).optional(),
  targets: rows,
  supplies: rows,
  limits: rows,
  recipeIds: z.array(z.string()),
  built: z.record(z.string(), z.number().int().nonnegative()).default({}),
  completed: z.array(z.string()).nullable().default(null),
  machines: z.record(
    z.string(),
    z.strictObject({ somersloops: z.number().optional(), maxClockRatio: z.number().optional() }),
  ),
  speed: z
    .strictObject({
      all: z.strictObject({ maxClockRatio: z.number().optional(), fillSomersloops: z.boolean().optional() }),
      buildings: z.record(
        z.string(),
        z.strictObject({ somersloops: z.number().optional(), maxClockRatio: z.number().optional() }),
      ),
    })
    .default({ all: {}, buildings: {} }),
  clocks: z.enum(['final', 'equal']).default('final'),
  priority: z.enum(['resources', 'power', 'machines']).default('resources'),
  power: z
    .strictObject({
      buildingId: z.string(),
      fuelItemId: z.string(),
      clock: z.number().min(0.01).max(2.5).optional(),
      also: z
        .array(
          z.strictObject({
            buildingId: z.string(),
            fuelItemId: z.string(),
            generators: z.int().positive().max(10_000),
            clock: z.number().min(0.01).max(2.5).optional(),
          }),
        )
        .max(8)
        .optional(),
    })
    .nullable()
    .default(null),
  factories: z.array(z.strictObject({ name: z.string().max(80), recipes: z.array(z.string()) })).default([]),
  logistics: z
    .strictObject({
      belt: z.string().nullable(),
      pipe: z.string().nullable(),
      sameTier: z.boolean(),
      all: extraction,
      resources: z.record(z.string(), extraction),
    })
    .default({ ...defaultLogistics, resources: {} }),
  nodes: z
    .strictObject({
      mode: z.enum(['off', 'world', 'mine']),
      mine: z.record(
        z.string(),
        z.strictObject({
          impure: z.int().nonnegative().max(999),
          normal: z.int().nonnegative().max(999),
          pure: z.int().nonnegative().max(999),
        }),
      ),
    })
    .default({ mode: 'off', mine: {} }),
  gameMode: z
    .strictObject({ partsCost: z.number().min(0.25).max(2), power: z.number().min(0.25).max(5) })
    .default({ partsCost: 1, power: 1 }),
  have: z
    .strictObject({
      shards: z.int().nonnegative().max(100_000).nullable(),
      somersloops: z.int().nonnegative().max(100_000).nullable(),
    })
    .default({ shards: null, somersloops: null }),
});
export type PlanFile = z.infer<typeof planFileSchema>;

export function toPlanFile({ dataset }: Loaded, draft: PlanDraft): PlanFile {
  const strip = (list: readonly RateRow[]) =>
    list.map(({ itemId, rate, why }) => ({ itemId, rate, ...(why && { why }) }));
  return {
    format: 'ficsitops-plan',
    version: 1,
    datasetId: dataset.datasetId,
    gameVersion: dataset.game.version,
    ...(draft.name && { name: draft.name }),
    targets: strip(draft.targets),
    supplies: strip(draft.supplies),
    limits: strip(draft.limits),
    recipeIds: [...draft.recipeIds].sort(),
    machines: draft.machines,
    speed: draft.speed,
    clocks: draft.clocks,
    priority: draft.priority,
    power: draft.power && {
      buildingId: draft.power.buildingId,
      fuelItemId: draft.power.fuelItemId,
      ...(draft.power.clock !== undefined && { clock: draft.power.clock }),
      ...(draft.power.also?.length && { also: draft.power.also.map((row) => ({ ...row })) }),
    },
    built: draft.built,
    completed: draft.completed && [...draft.completed].sort(),
    factories: draft.factories.map(({ name, recipes }) => ({ name, recipes: [...recipes] })),
    logistics: { ...draft.logistics, resources: { ...draft.logistics.resources } },
    nodes: { mode: draft.nodes.mode, mine: { ...draft.nodes.mine } },
    gameMode: { ...draft.gameMode },
    have: { ...draft.have },
  };
}

function placeCounts({ operations }: Loaded, built: Built): Built {
  return Object.fromEntries(
    Object.entries(built).map(([key, count]) => {
      const stations = operations.filter(({ recipeId }) => recipeId === key);
      return [stations.length === 1 ? builtKey(stations[0]) : key, count];
    }),
  );
}

export function fromPlanFile(
  loaded: Loaded,
  file: PlanFile,
): { ok: true; draft: PlanDraft; sameData: boolean } | { ok: false; missing: string[] } {
  const recipes = new Set(plannableRecipes(loaded).map(({ recipeId }) => recipeId));
  const items = [file.targets, file.supplies, file.limits]
    .flat()
    .map(({ itemId }) => itemId)
    .filter(Boolean);
  const missing = [
    ...new Set([
      ...(file.completed ?? []).filter((id) => !Object.hasOwn(loaded.dataset.schematics, id)),
      ...items.filter((id) => !Object.hasOwn(loaded.dataset.items, id)),
      ...[...file.recipeIds, ...Object.keys(file.machines)].filter((id) => !recipes.has(id)),
      ...Object.keys(file.built)
        .map(recipeOfKey)
        .filter((id) => !recipes.has(id) && !Object.hasOwn(loaded.dataset.items, id)),
    ]),
  ];
  if (missing.length) return { ok: false, missing };
  const restore = (list: PlanFile['targets']) =>
    list.map(({ itemId, rate, why }) => newRow(itemId, tidySaved(rate), why));
  const sameData = file.datasetId === loaded.dataset.datasetId;
  return {
    ok: true,
    sameData,
    draft: {
      ...defaultDraft(loaded),
      name: file.name ?? '',
      targets: restore(file.targets),
      supplies: restore(file.supplies),
      limits: restore(file.limits),
      recipeIds: new Set(file.recipeIds),
      machines: file.machines,
      clocks: file.clocks,
      speed: {
        all: file.speed.all,
        buildings: Object.fromEntries(
          Object.entries(file.speed.buildings).filter(([id]) => Object.hasOwn(loaded.dataset.buildings, id)),
        ),
      },
      priority: file.priority,
      power:
        file.power && loaded.powerSources.some((source) => source.buildingId === file.power!.buildingId)
          ? {
              ...file.power,
              also: file.power.also?.filter(({ buildingId }) =>
                loaded.powerSources.some((source) => source.buildingId === buildingId),
              ),
            }
          : null,
      built: sameData ? placeCounts(loaded, file.built) : file.built,
      completed: file.completed && new Set(file.completed),
      factories: file.factories,
      logistics: file.logistics,
      nodes: file.nodes,
      gameMode: file.gameMode,
      have: file.have,
    },
  };
}
