import type { Operation } from './load-dataset.ts';
import { runMachine, type MachineRun } from './run-machine.ts';

type Run = Extract<MachineRun, { ok: true }>;
export type MachineSettings = {
  somersloops?: number;
  maxClockRatio?: number;
  lockedClock?: boolean;
};
export type ClockMode = 'equal' | 'final';
export type MachineRow = {
  recipeId: string;
  buildingId: string;
  machines: number;
  clockRatio: number;
  utilization: number;
  final: { clockRatio: number; utilization: number } | null;
  somersloops: number;
  shards: number;
  power: Run['power'];
};
const FLOAT_ERROR = 1e-12;
export type ScheduleResult =
  { ok: true; row: MachineRow } | { ok: false; code: Extract<MachineRun, { ok: false }>['code'] | 'rate.invalid' };

export function amplifyOperation(operation: Operation, somersloops: number): Operation | null {
  const run = runMachine(operation, { somersloops });
  if (!run.ok) return null;
  return {
    ...operation,
    outputs: operation.outputs.map((amount, index) => ({
      ...amount,
      amount: run.outputs[index].perMinute / run.cyclesPerMinute,
    })),
  };
}

export function scheduleMachines(
  operation: Operation,
  cyclesPerMinute: number,
  settings: MachineSettings = {},
  mode: ClockMode = 'equal',
): ScheduleResult {
  if (!Number.isFinite(cyclesPerMinute) || cyclesPerMinute <= 0) return { ok: false, code: 'rate.invalid' };
  const { clock, baseCyclesPerMinute } = operation;
  const somersloops = settings.somersloops ?? 0;
  const fastest = runMachine(operation, {
    clockRatio: settings.lockedClock ? undefined : settings.maxClockRatio,
    somersloops,
  });
  if (!fastest.ok) return fastest;
  const machines = Math.max(1, Math.ceil((cyclesPerMinute / fastest.cyclesPerMinute) * (1 - FLOAT_ERROR)));
  const highest = settings.lockedClock ? 1 : (settings.maxClockRatio ?? 1);
  const settle = (exact: number) => {
    const clockRatio =
      clock.kind === 'adjustable' && !settings.lockedClock ? Math.min(highest, Math.max(clock.ratio.min, exact)) : 1;
    return { clockRatio, utilization: Math.min(1, exact / clockRatio) };
  };
  const needed = cyclesPerMinute / baseCyclesPerMinute;
  const left = needed - (machines - 1) * highest;
  const final = mode === 'final' && machines > 1 && left < highest * (1 - 1e-9) ? settle(left) : null;
  const each = final ? { clockRatio: highest, utilization: 1 } : settle(needed / machines);
  const run = runMachine(operation, { clockRatio: each.clockRatio, somersloops });
  if (!run.ok) return run;
  const last = final ? runMachine(operation, { clockRatio: final.clockRatio, somersloops }) : run;
  if (!last.ok) return last;
  const sum = (one: number, other: number) => one * (machines - 1) + other;
  return {
    ok: true,
    row: {
      recipeId: operation.recipeId,
      buildingId: operation.buildingId,
      machines,
      ...each,
      final,
      somersloops: somersloops * machines,
      shards: sum(run.shards, last.shards),
      power: run.power &&
        last.power && {
          minMw: sum(run.power.minMw, last.power.minMw),
          maxMw: sum(run.power.maxMw, last.power.maxMw),
          averageMw:
            run.power.averageMw === null || last.power.averageMw === null
              ? null
              : sum(run.power.averageMw, last.power.averageMw),
        },
    },
  };
}

export function totalSchedule(rows: readonly MachineRow[]) {
  const known = rows.flatMap(({ power }) => (power ? [power] : []));
  const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
  const complete = known.length === rows.length;
  return {
    machines: sum(rows.map((row) => row.machines)),
    somersloops: sum(rows.map((row) => row.somersloops)),
    shards: sum(rows.map((row) => row.shards)),
    minMw: sum(known.map((power) => power.minMw)),
    maxMw: sum(known.map((power) => power.maxMw)),
    averageMw:
      complete && known.every((power) => power.averageMw !== null)
        ? sum(known.map((power) => power.averageMw ?? 0))
        : null,
    unknownPower: rows.filter(({ power }) => !power).map(({ recipeId }) => recipeId),
  };
}
