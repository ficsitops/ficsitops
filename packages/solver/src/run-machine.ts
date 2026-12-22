import type { Operation } from './load-dataset.ts';

type Rate = { itemId: string; perMinute: number; unit: 'item' | 'm3' };
const FLOOR_MW = 0.1;
const ENCODER_STEPS = [0.5, 0.1, 0.4, 0.8, 0.6, 0.5, 0.9, 0.2, 1, 0];

export type MachineRun =
  | {
      ok: true;
      cyclesPerMinute: number;
      inputs: readonly Rate[];
      outputs: readonly Rate[];
      shards: number;
      power: { minMw: number; maxMw: number; averageMw: number | null } | null;
    }
  | { ok: false; code: 'clock.range' | 'clock.unknown' | 'amplification.range' | 'amplification.unknown' };

export function runMachine(
  operation: Operation,
  setup: { clockRatio?: number; somersloops?: number } = {},
): MachineRun {
  const { clock, amplification, power } = operation;
  const clockRatio = setup.clockRatio ?? 1;
  const somersloops = setup.somersloops ?? 0;
  let shards = 0;
  if (clockRatio !== 1) {
    if (clock.kind === 'unknown') return { ok: false, code: 'clock.unknown' };
    if (clock.kind === 'fixed' || !(clockRatio >= clock.ratio.min && clockRatio <= clock.ratio.max)) {
      return { ok: false, code: 'clock.range' };
    }
    const extra = clockRatio - clock.withoutShardsMax;
    if (extra > 0) shards = Math.ceil(extra / clock.incrementPerShard - 1e-9);
  }
  let boost = 1;
  let powerBoost = 1;
  if (somersloops !== 0) {
    if (amplification.kind === 'unknown') return { ok: false, code: 'amplification.unknown' };
    if (
      amplification.kind !== 'output' ||
      !Number.isInteger(somersloops) ||
      somersloops < 0 ||
      somersloops > amplification.slots
    )
      return { ok: false, code: 'amplification.range' };
    boost = 1 + somersloops * amplification.incrementPerSlot;
    powerBoost = boost ** amplification.powerExponent;
  }
  const cyclesPerMinute = operation.baseCyclesPerMinute * clockRatio;
  const rates = (side: Operation['inputs'], factor: number): Rate[] =>
    side.map(({ itemId, amount, unit }) => ({
      itemId,
      unit,
      perMinute: amount * cyclesPerMinute * factor,
    }));
  let draw: Extract<MachineRun, { ok: true }>['power'] = null;
  if (power.kind !== 'unknown') {
    const factor = clockRatio ** power.clockExponent * powerBoost;
    if (power.kind === 'fixed') {
      const mw = power.baseMw && Math.max(FLOOR_MW, power.baseMw * factor);
      draw = { minMw: mw, maxMw: mw, averageMw: mw };
    } else {
      const at = (share: number) =>
        Math.max(FLOOR_MW, Math.max(FLOOR_MW, power.constantMw + power.spanMw * share) * factor);
      const averageMw =
        power.profile === 'unknown'
          ? null
          : power.profile === 'stepSequence'
            ? ENCODER_STEPS.reduce((total, share) => total + at(share), 0) / ENCODER_STEPS.length
            : at(0.5);
      draw = { minMw: at(0), maxMw: at(1), averageMw };
    }
  }
  return {
    ok: true,
    cyclesPerMinute,
    inputs: rates(operation.inputs, 1),
    outputs: rates(operation.outputs, boost),
    shards,
    power: draw,
  };
}
