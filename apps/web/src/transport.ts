import type { FactoryRequest, FactoryResult } from '../../../packages/solver/src/plan-factory.ts';
import { amplifyOperation } from '../../../packages/solver/src/schedule-machines.ts';
import type { Loaded, PlanDraft } from './game-data.ts';
import { chosenTiers, defaultLogistics, unlockState, type Logistics, type Tier } from './logistics.ts';

type Plan = Extract<FactoryResult, { status: 'optimal' }>;
export type Carriers = Readonly<Record<'item' | 'm3', readonly Tier[]>>;
const FLOAT_ERROR = 1e-12;

export function availableCarriers(
  loaded: Loaded,
  completed: PlanDraft['completed'],
  logistics: Logistics = defaultLogistics,
): Carriers {
  const { unlocked } = unlockState(loaded, completed);
  return {
    item: chosenTiers(loaded, 'belt', unlocked, logistics),
    m3: chosenTiers(loaded, 'pipe', unlocked, logistics),
  };
}

export function linesFor(carriers: readonly Tier[], perMinute: number): { buildingId: string; lines: number } | null {
  const needed = perMinute * (1 - FLOAT_ERROR);
  const single = carriers.find((carrier) => carrier.perMinute >= needed);
  if (single) return { buildingId: single.buildingId, lines: 1 };
  const fastest = carriers.at(-1);
  return fastest ? { buildingId: fastest.buildingId, lines: Math.ceil(needed / fastest.perMinute) } : null;
}

export function overloadedMachines(
  plan: Plan,
  request: FactoryRequest,
  { dataset, operations }: Loaded,
  carriers: Carriers,
) {
  return plan.machines.flatMap(({ recipeId, buildingId, machines, clockRatio, utilization, final }) => {
    const { cyclesPerMinute } = plan.operations.find(
      (row) => row.recipeId === recipeId && row.buildingId === buildingId,
    )!;
    const original = operations.find((row) => row.recipeId === recipeId && row.buildingId === buildingId)!;
    const operation = amplifyOperation(original, request.machines?.[recipeId]?.somersloops ?? 0) ?? original;
    return (['inputs', 'outputs'] as const).flatMap((side) =>
      operation[side].flatMap(({ itemId, amount }) => {
        const perMinute =
          amount * (final ? operation.baseCyclesPerMinute * clockRatio : cyclesPerMinute / machines / utilization);
        const line = linesFor(carriers[dataset.items[itemId].unit], perMinute);
        return line && line.lines > 1
          ? [{ recipeId, buildingId, itemId, side, perMinute, carrierId: line.buildingId }]
          : [];
      }),
    );
  });
}

export const tierNumber = (buildingId: string) => Number(/mk\.?(\d)/i.exec(buildingId)?.[1] ?? 1);
