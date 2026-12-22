import type { FactoryRequest, FactoryResult } from '../../../packages/solver/src/plan-factory.ts';
import { evaluateProgression } from '../../../packages/solver/src/progression.ts';
import { amplifyOperation } from '../../../packages/solver/src/schedule-machines.ts';
import type { Loaded, PlanDraft } from './game-data.ts';

type Plan = Extract<FactoryResult, { status: 'optimal' }>;
type Carrier = { buildingId: string; perMinute: number };
export type Carriers = Readonly<Record<'item' | 'm3', readonly Carrier[]>>;
const FLOAT_ERROR = 1e-12;

export function availableCarriers({ dataset }: Loaded, completed: PlanDraft['completed']): Carriers {
  const progress = completed && evaluateProgression(dataset, { completedSchematicIds: [...completed] });
  if (progress && !progress.ok) throw new Error(progress.diagnostics[0].message);
  const usable = dataset.transport
    .filter(({ buildingId }) => !progress || progress.buildings[buildingId] === 'unlocked')
    // Variants that only look different have longer IDs. Name the plain one.
    .sort((a, b) => a.buildingId.length - b.buildingId.length || (a.buildingId < b.buildingId ? -1 : 1));
  const pick = (rows: readonly Carrier[]) =>
    rows
      .filter(({ perMinute }, index) => rows.findIndex((row) => row.perMinute === perMinute) === index)
      .sort((a, b) => a.perMinute - b.perMinute);
  return {
    item: pick(
      usable.flatMap((row) =>
        row.kind === 'belt' ? [{ buildingId: row.buildingId, perMinute: row.nominalItemsPerMinute }] : [],
      ),
    ),
    m3: pick(
      usable.flatMap((row) =>
        row.kind === 'pipe' ? [{ buildingId: row.buildingId, perMinute: row.nominalM3PerMinute }] : [],
      ),
    ),
  };
}

export function linesFor(
  carriers: readonly Carrier[],
  perMinute: number,
): { buildingId: string; lines: number } | null {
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
