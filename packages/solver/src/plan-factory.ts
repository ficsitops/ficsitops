import { applyGameMode, type GameMode } from './game-mode.ts';
import type { LinearSolver } from './linear-program.ts';
import type { DatasetDiagnostic, loadProductionDataset } from './load-dataset.ts';
import { powerItself, type PowerChoice, type PowerPlant } from './power-plant.ts';
import { runMachine } from './run-machine.ts';
import {
  amplifyOperation,
  scheduleMachines,
  totalSchedule,
  type ClockMode,
  type MachineRow,
  type MachineSettings,
} from './schedule-machines.ts';
import { solvePlan, usableOperations, type PlanRequest, type PlanResult } from './solve-plan.ts';

type Loaded = Extract<Awaited<ReturnType<typeof loadProductionDataset>>, { ok: true }>;
export type FactoryRequest = PlanRequest & {
  machines?: Readonly<Record<string, MachineSettings>>;
  clocks?: ClockMode;
  priority?: 'resources' | 'power' | 'machines';
  power?: PowerChoice;
  mining?: readonly MiningEstimate[];
  gameMode?: GameMode;
};
export type MiningEstimate = { itemId: string; buildingId: string; perExtractor: number; mw: number };
export type FactoryResult =
  | (Extract<PlanResult, { status: 'optimal' }> & {
      machines: readonly MachineRow[];
      totals: ReturnType<typeof totalSchedule>;
      plant?: PowerPlant;
    })
  | Exclude<PlanResult, { status: 'optimal' }>;

export function planFactory(original: Loaded, request: FactoryRequest, solve: LinearSolver): FactoryResult {
  const loaded = applyGameMode(original, request.gameMode);
  return request.power ? powerItself(loaded, request, solve, planMachines) : planMachines(loaded, request, solve);
}

function planMachines({ dataset, operations }: Loaded, request: FactoryRequest, solve: LinearSolver): FactoryResult {
  const diagnostics: DatasetDiagnostic[] = [];
  const settings = new Map(Object.entries(request.machines ?? {}));
  const known = new Set(operations.map(({ recipeId }) => recipeId));
  for (const id of settings.keys()) {
    if (!known.has(id))
      diagnostics.push({ code: 'plan.recipe', path: `machines.${id}`, message: `Unknown recipe ${id}` });
  }
  const usable = new Set(usableOperations(operations, request));
  const configured = operations.map((operation) => {
    const setup = settings.get(operation.recipeId);
    if (!setup || !usable.has(operation)) return operation;
    const check = scheduleMachines(operation, operation.baseCyclesPerMinute, setup);
    const amplified = check.ok ? amplifyOperation(operation, setup.somersloops ?? 0) : null;
    if (!check.ok)
      diagnostics.push({
        code: check.code,
        path: `machines.${operation.recipeId}`,
        message: `${operation.buildingId} does not support these settings`,
      });
    return amplified ?? operation;
  });
  if (diagnostics.length) return { status: 'invalid', diagnostics };

  const { priority = 'resources' } = request;
  const estimate = ({ recipeId, buildingId }: (typeof operations)[number]) => {
    const setup = settings.get(recipeId);
    const original = operations.find(
      (operation) => operation.recipeId === recipeId && operation.buildingId === buildingId,
    )!;
    const run = runMachine(original, { clockRatio: setup?.maxClockRatio, somersloops: setup?.somersloops });
    if (!run.ok) return null;
    const used = priority === 'machines' ? 1 : (run.power?.averageMw ?? run.power?.maxMw);
    return used === undefined ? null : used / run.cyclesPerMinute;
  };
  const estimates = configured.map(estimate).filter((value) => value !== null);
  const unknown = 2 * Math.max(1, ...estimates);
  const cost = (operation: (typeof operations)[number]) => estimate(operation) ?? unknown;
  const plan = solvePlan(dataset, configured, request, solve, priority === 'resources' ? undefined : cost);
  if (plan.status !== 'optimal') return plan;
  const machines: MachineRow[] = [];
  for (const { recipeId, buildingId, cyclesPerMinute } of plan.operations) {
    const original = operations.find(
      (operation) => operation.recipeId === recipeId && operation.buildingId === buildingId,
    )!;
    const result = scheduleMachines(original, cyclesPerMinute, settings.get(recipeId), request.clocks);
    if (!result.ok) return { status: 'failed', message: `Could not size ${recipeId}: ${result.code}` };
    machines.push(result.row);
  }
  return { ...plan, machines, totals: totalSchedule(machines) };
}
