import { z } from 'zod';
import type { KeptFactory } from './factory-groups.ts';
import { defaultLogistics, type Logistics } from './logistics.ts';
import { capByItem, extractorEstimates, nodeCaps, noNodes, type NodeSetting } from './map-nodes.ts';
import type { loadProductionDataset } from '../../../packages/solver/src/load-dataset.ts';
import type { Built } from './build-progress.ts';
import { settingsFor, noSpeed, type Allowed, type Speed } from './speed.ts';
import { unlockedParts } from './unlocks.ts';
import type { FactoryRequest } from '../../../packages/solver/src/plan-factory.ts';

export type Loaded = Extract<Awaited<ReturnType<typeof loadProductionDataset>>, { ok: true }>;
export type Names = z.infer<typeof namesSchema>;
export const namesSchema = z.object({
  datasetId: z.string(),
  locale: z.string(),
  names: z.record(z.string(), z.string()),
});

export type RateRow = {
  key: number;
  itemId: string;
  rate: string;
  why?: string;
};
let lastKey = 0;
export const newRow = (itemId = '', rate = '', why?: string): RateRow => ({
  key: ++lastKey,
  itemId,
  rate,
  ...(why && { why }),
});
export type PlanDraft = {
  name: string;
  targets: readonly RateRow[];
  supplies: readonly RateRow[];
  limits: readonly RateRow[];
  recipeIds: ReadonlySet<string>;
  machines: NonNullable<FactoryRequest['machines']>;
  speed: Speed;
  clocks: NonNullable<FactoryRequest['clocks']>;
  priority: NonNullable<FactoryRequest['priority']>;
  power: NonNullable<FactoryRequest['power']> | null;
  built: Built;
  completed: ReadonlySet<string> | null;
  factories: readonly KeptFactory[];
  logistics: Logistics;
  nodes: NodeSetting;
  gameMode: { partsCost: number; power: number };
  have: Have;
};
export type Have = { shards: number | null; somersloops: number | null };

export async function readFiles(files: readonly File[]): Promise<{ dataset?: unknown; names?: Names; plan?: unknown }> {
  const found: { dataset?: unknown; names?: Names; plan?: unknown } = {};
  for (const file of files) {
    let content: unknown;
    try {
      content = JSON.parse(await file.text());
    } catch {
      throw new Error(`${file.name} is not a JSON file`);
    }
    const names = namesSchema.safeParse(content);
    const fields = typeof content === 'object' && content !== null ? content : {};
    if (names.success) found.names = names.data;
    else if ('format' in fields && fields.format === 'ficsitops-plan') found.plan = content;
    else if ('schemaVersion' in fields) found.dataset = content;
    else throw new Error(`${file.name} is not a game data, names or plan file`);
  }
  return found;
}

export function labelFor(names: Names | null, id: string): string {
  return (
    names?.names[id] ??
    id
      .replace(/^(Desc|Recipe|Build|BP)_/, '')
      .replace(/_C$/, '')
      .replace(/_/g, ' ')
      .replace(/([a-z])([A-Z0-9])/g, '$1 $2')
  );
}

export const FREE_RECIPE_MACHINES = 1000;

export function plannableRecipes({ operations }: Loaded) {
  return [...new Map(operations.map((operation) => [operation.recipeId, operation])).values()];
}

export function defaultDraft(loaded: Loaded): PlanDraft {
  return {
    name: '',
    targets: [],
    supplies: [],
    limits: [],
    machines: {},
    speed: noSpeed,
    clocks: 'final',
    priority: 'resources',
    power: null,
    built: {},
    completed: null,
    factories: [],
    logistics: defaultLogistics,
    nodes: noNodes,
    gameMode: { partsCost: 1, power: 1 },
    have: { shards: null, somersloops: null },
    recipeIds: new Set(
      plannableRecipes(loaded)
        .filter(({ content, variant }) => content === 'base' && variant === 'standard')
        .filter(({ outputs }) => !outputs.every(({ itemId }) => loaded.dataset.items[itemId].resource))
        .map(({ recipeId }) => recipeId),
    ),
  };
}

function parseRows(rows: readonly RateRow[]) {
  const seen = new Set<string>();
  const problems = new Map<number, string>();
  const values: { itemId: string; rate: number }[] = [];
  for (const { key, itemId, rate } of rows) {
    if (!itemId) continue;
    const value = rate.trim() === '' ? Number.NaN : Number(rate);
    if (seen.has(itemId)) problems.set(key, 'This item is already listed');
    else if (!Number.isFinite(value) || value < 0) problems.set(key, 'Enter a rate of zero or more');
    else values.push({ itemId, rate: value });
    seen.add(itemId);
  }
  return { values, problems };
}

export const allowedBoosts = (loaded: Loaded, completed: ReadonlySet<string> | null): Allowed =>
  completed && unlockedParts(loaded, completed).capabilities;

export function recipeSettings(
  loaded: Loaded,
  draft: PlanDraft,
  recipeIds: readonly string[],
): NonNullable<FactoryRequest['machines']> {
  const allowed = allowedBoosts(loaded, draft.completed);
  const enabled = new Set(recipeIds);
  return Object.fromEntries(
    plannableRecipes(loaded)
      .filter(({ recipeId }) => enabled.has(recipeId))
      .map(
        (operation) =>
          [
            operation.recipeId,
            settingsFor(operation, draft.speed, draft.machines[operation.recipeId], allowed),
          ] as const,
      )
      .filter(([, settings]) => Object.keys(settings).length > 0),
  );
}

export function draftRequest(
  loaded: Loaded,
  draft: PlanDraft,
): { request: FactoryRequest | null; problems: ReadonlyMap<number, string> } {
  const targets = parseRows(draft.targets);
  const supplies = parseRows(draft.supplies);
  const limits = parseRows(draft.limits);
  const problems = new Map([...targets.problems, ...supplies.problems, ...limits.problems]);
  if (problems.size || !targets.values.some(({ rate }) => rate > 0)) return { request: null, problems };
  const unlocked = draft.completed && unlockedParts(loaded, draft.completed);
  const recipeIds = [...draft.recipeIds].filter((id) => !unlocked || unlocked.recipes.has(id));
  const enabled = new Set(recipeIds);
  const limitFor = new Map(limits.values.map(({ itemId, rate }) => [itemId, rate]));
  for (const [itemId, cap] of capByItem(nodeCaps(loaded, draft.completed, draft.nodes, draft.logistics))) {
    limitFor.set(itemId, Math.min(limitFor.get(itemId) ?? Number.POSITIVE_INFINITY, cap));
  }
  const free = new Set(
    loaded.extractionSources.filter(({ placement }) => placement === 'waterBody').map(({ itemId }) => itemId),
  );
  return {
    problems,
    request: {
      targets: targets.values.map(({ itemId, rate }) => ({ itemId, perMinute: rate })),
      supplies: supplies.values.map(({ itemId, rate }) => ({ itemId, maxPerMinute: rate })),
      resources: Object.keys(loaded.dataset.items)
        .filter((id) => loaded.dataset.items[id].resource)
        .map((itemId) => ({ itemId, maxPerMinute: limitFor.get(itemId) ?? null, weight: free.has(itemId) ? 0 : 1 })),
      recipeIds,
      buildingIds: unlocked ? [...unlocked.buildings] : undefined,
      machines: recipeSettings(loaded, draft, recipeIds),
      clocks: draft.clocks,
      priority: draft.priority,
      ...(draft.power && {
        power: draft.power,
        mining: extractorEstimates(loaded, draft.completed, draft.logistics).map(
          ({ itemId, buildingId, perExtractor, mw }) => ({
            itemId,
            buildingId,
            perExtractor,
            mw: mw * draft.gameMode.power,
          }),
        ),
      }),
      ...((draft.gameMode.partsCost !== 1 || draft.gameMode.power !== 1) && { gameMode: draft.gameMode }),
      operationCaps: plannableRecipes(loaded)
        .filter(({ recipeId, requiresCapacityBound }) => requiresCapacityBound && enabled.has(recipeId))
        .map(({ recipeId, baseCyclesPerMinute }) => ({
          recipeId,
          maxOperationCyclesPerMinute: FREE_RECIPE_MACHINES * baseCyclesPerMinute,
        })),
    },
  };
}
