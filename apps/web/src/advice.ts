import type { FactoryRequest, FactoryResult } from '../../../packages/solver/src/plan-factory.ts';
import {
  amplifyOperation,
  scheduleMachines,
  type MachineSettings,
} from '../../../packages/solver/src/schedule-machines.ts';
import { plannableRecipes, type Loaded } from './game-data.ts';

export type Plan = Extract<FactoryResult, { status: 'optimal' }>;
export type Usage = { resources: number; power: number | null; machines: number };
export type Option = { recipeId: string; usage: Usage; somersloops: number; extraResources: readonly string[] };

export const extraResources = (now: Plan, changed: Plan) =>
  changed.resources.map(({ itemId }) => itemId).filter((id) => !now.resources.some(({ itemId }) => itemId === id));

export function usageOf(plan: Plan, { resources }: FactoryRequest): Usage {
  const weights = new Map(resources.map(({ itemId, weight }) => [itemId, weight]));
  return {
    resources: plan.resources.reduce((sum, { itemId, perMinute }) => sum + perMinute * (weights.get(itemId) ?? 0), 0),
    power: plan.totals.averageMw,
    machines: plan.totals.machines,
  };
}

export function alternatesToTry(loaded: Loaded, request: FactoryRequest, plan: Plan): string[] {
  const enabled = new Set(request.recipeIds);
  const used = new Set(plan.operations.map(({ recipeId }) => recipeId));
  const made = new Set(
    loaded.operations
      .filter(({ recipeId }) => used.has(recipeId))
      .flatMap(({ outputs }) => outputs.map(({ itemId }) => itemId)),
  );
  return plannableRecipes(loaded)
    .filter(
      ({ recipeId, variant, content, outputs, requiresCapacityBound }) =>
        variant === 'alternate' &&
        content === 'base' &&
        !requiresCapacityBound &&
        !enabled.has(recipeId) &&
        outputs.some(({ itemId }) => made.has(itemId)),
    )
    .map(({ recipeId }) => recipeId);
}
export const withAlternate = (request: FactoryRequest, recipeId: string): FactoryRequest => ({
  ...request,
  recipeIds: [...request.recipeIds, recipeId],
});

export function recipesToAmplify(
  loaded: Loaded,
  request: FactoryRequest,
  plan: Plan,
): { recipeId: string; slots: number }[] {
  return plan.operations.flatMap(({ recipeId, buildingId }) => {
    const { amplification } = loaded.operations.find(
      (row) => row.recipeId === recipeId && row.buildingId === buildingId,
    )!;
    if (amplification.kind !== 'output' || (request.machines?.[recipeId]?.somersloops ?? 0) >= amplification.slots)
      return [];
    return [{ recipeId, slots: amplification.slots }];
  });
}
export const withSomersloops = (request: FactoryRequest, recipeId: string, somersloops: number): FactoryRequest => ({
  ...request,
  machines: { ...request.machines, [recipeId]: { ...request.machines?.[recipeId], somersloops } },
});

export function better(options: readonly Option[], now: Usage, by: 'resources' | 'power' | 'machines'): Option[] {
  const value = ({ [by]: used }: Usage) => used ?? Number.POSITIVE_INFINITY;
  return options
    .filter(({ usage }) => value(usage) < value(now) * (1 - 1e-3))
    .sort((a, b) => value(a.usage) - value(b.usage));
}

export function shardChoices(loaded: Loaded, request: FactoryRequest, plan: Plan) {
  return plan.operations
    .flatMap(({ recipeId, buildingId, cyclesPerMinute }, index) => {
      const now = plan.machines[index];
      const operation = loaded.operations.find((row) => row.recipeId === recipeId && row.buildingId === buildingId)!;
      const settings = request.machines?.[recipeId] ?? {};
      if (operation.clock.kind !== 'adjustable') return [];
      const { max } = operation.clock.ratio;
      if ((settings.maxClockRatio ?? 1) >= max) return [];
      const fast = scheduleMachines(operation, cyclesPerMinute, { ...settings, maxClockRatio: max }, request.clocks);
      if (!fast.ok || fast.row.machines >= now.machines) return [];
      const before = now.power?.averageMw,
        after = fast.row.power?.averageMw;
      return [
        {
          recipeId,
          saved: now.machines - fast.row.machines,
          shards: fast.row.shards - now.shards,
          max,
          extraMw: before == null || after == null ? null : after - before,
        },
      ];
    })
    .sort((a, b) => b.saved / b.shards - a.saved / a.shards || b.saved - a.saved);
}

export type SpeedWay = {
  settings: MachineSettings;
  machines: number;
  mw: number | null;
  shards: number;
  somersloops: number;
  raw: number;
};

export function rawCosts(loaded: Loaded, request: FactoryRequest, plan: Plan) {
  const cost = new Map(request.resources.map(({ itemId, weight }) => [itemId, weight]));
  const made = plan.operations.flatMap(({ recipeId, buildingId, cyclesPerMinute }) => {
    const operation = loaded.operations.find((row) => row.recipeId === recipeId && row.buildingId === buildingId);
    const somersloops = request.machines?.[recipeId]?.somersloops ?? 0;
    const run = operation && (somersloops ? amplifyOperation(operation, somersloops) : operation);
    return run && cyclesPerMinute > 0 ? [run] : [];
  });
  for (let pass = 0; pass < made.length + 1; pass++) {
    for (const { inputs, outputs } of made) {
      const raw = inputs.reduce((sum, { itemId, amount }) => sum + amount * (cost.get(itemId) ?? 0), 0);
      const total = outputs.reduce((sum, { amount }) => sum + amount, 0);
      for (const { itemId } of outputs)
        if (!request.resources.some((row) => row.itemId === itemId)) cost.set(itemId, total > 0 ? raw / total : 0);
    }
  }
  return cost;
}
export type SpeedChoice = {
  recipeId: string;
  now: SpeedWay;
  plain: SpeedWay;
  overclocked: SpeedWay | null;
  amplified: SpeedWay | null;
  underslooped: SpeedWay | null;
  suggest: 'plain' | 'overclocked' | 'amplified' | null;
};

export function speedChoices(
  loaded: Loaded,
  request: FactoryRequest,
  plan: Plan,
  allowed: { overclock: boolean; amplification: boolean },
): SpeedChoice[] {
  const priority = request.priority ?? 'resources';
  const costs = rawCosts(loaded, request, plan);
  const rows = plan.operations.flatMap(({ recipeId, buildingId, cyclesPerMinute }) => {
    const operation = loaded.operations.find((row) => row.recipeId === recipeId && row.buildingId === buildingId);
    if (!operation) return [];
    const current = request.machines?.[recipeId] ?? {};
    const outputOf = (somersloops: number) =>
      (somersloops ? amplifyOperation(operation, somersloops) : operation)?.outputs[0]?.amount ?? 0;
    const rate = cyclesPerMinute * outputOf(current.somersloops ?? 0);
    if (!(rate > 0)) return [];
    const way = (settings: MachineSettings): SpeedWay | null => {
      const perCycle = outputOf(settings.somersloops ?? 0);
      if (!(perCycle > 0)) return null;
      const cycles = rate / perCycle;
      const run = scheduleMachines(operation, cycles, settings, request.clocks);
      if (!run.ok) return null;
      return {
        settings,
        machines: run.row.machines,
        mw: run.row.power?.averageMw ?? null,
        shards: run.row.shards,
        somersloops: run.row.somersloops,
        raw: operation.inputs.reduce((sum, { itemId, amount }) => sum + amount * cycles * (costs.get(itemId) ?? 0), 0),
      };
    };
    const now = way(current);
    const plain = way({ maxClockRatio: 1, somersloops: 0, lockedClock: current.lockedClock });
    if (!now || !plain) return [];
    const max = operation.clock.kind === 'adjustable' ? operation.clock.ratio.max : 1;
    const overclocked = allowed.overclock && max > 1 ? way({ maxClockRatio: max, somersloops: 0 }) : null;
    const slots = operation.amplification.kind === 'output' ? operation.amplification.slots : 0;
    const amplified =
      allowed.amplification && slots > 0 && operation.inputs.length > 0
        ? way({ maxClockRatio: current.maxClockRatio ?? 1, somersloops: slots, lockedClock: current.lockedClock })
        : null;
    const boost = operation.amplification.kind === 'output' ? 1 + slots * operation.amplification.incrementPerSlot : 1;
    const underslooped =
      amplified &&
      boost > 1 &&
      operation.clock.kind === 'adjustable' &&
      operation.clock.ratio.min <= 1 / boost &&
      allowed.overclock
        ? way({ maxClockRatio: 1 / boost, somersloops: slots })
        : null;
    const pick =
      priority === 'power'
        ? ('plain' as const)
        : priority === 'machines'
          ? overclocked && overclocked.machines < plain.machines
            ? ('overclocked' as const)
            : ('plain' as const)
          : amplified
            ? ('amplified' as const)
            : ('plain' as const);
    const chosen = { plain, overclocked, amplified }[pick]!;
    const same =
      chosen.machines === now.machines && chosen.somersloops === now.somersloops && chosen.shards === now.shards;
    return [{ recipeId, now, plain, overclocked, amplified, underslooped, suggest: same ? null : pick }];
  });
  if (priority !== 'resources') return rows;
  const perSloop = ({ now, amplified }: SpeedChoice) =>
    amplified ? (now.raw - amplified.raw) / Math.max(1, amplified.somersloops - now.somersloops) : 0;
  const best = new Set(
    rows
      .filter(({ suggest }) => suggest === 'amplified')
      .sort((a, b) => perSloop(b) - perSloop(a))
      .slice(0, SLOOP_PICKS)
      .map(({ recipeId }) => recipeId),
  );
  return rows.map((row) => (row.suggest === 'amplified' && !best.has(row.recipeId) ? { ...row, suggest: null } : row));
}
export const SLOOP_PICKS = 3;
