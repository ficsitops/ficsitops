import type { MachineSettings } from '../../../packages/solver/src/schedule-machines.ts';
import type { Operation } from '../../../packages/solver/src/load-dataset.ts';

export type Speed = {
  all: { maxClockRatio?: number; fillSomersloops?: boolean };
  buildings: Readonly<Record<string, MachineSettings>>;
};
export const noSpeed: Speed = { all: {}, buildings: {} };

export type Allowed = ReadonlySet<'overclock' | 'amplification'> | null;

export function settingsFor(
  operation: Operation,
  speed: Speed,
  own: MachineSettings | undefined,
  allowed: Allowed,
): MachineSettings {
  const type = speed.buildings[operation.buildingId];
  const { clock, amplification } = operation;
  const settings: MachineSettings = {};
  const wanted = own?.maxClockRatio ?? type?.maxClockRatio ?? speed.all.maxClockRatio;
  if (clock.kind === 'adjustable' && allowed && !allowed.has('overclock')) {
    settings.lockedClock = true;
  } else if (wanted !== undefined && clock.kind === 'adjustable') {
    const highest = allowed && !allowed.has('overclock') ? clock.withoutShardsMax : clock.ratio.max;
    const ratio = Math.min(highest, Math.max(clock.ratio.min, wanted));
    if (ratio !== 1) settings.maxClockRatio = ratio;
  }
  if (amplification.kind === 'output' && (!allowed || allowed.has('amplification'))) {
    const count = own?.somersloops ?? type?.somersloops ?? (speed.all.fillSomersloops ? amplification.slots : 0);
    const slots = Math.min(amplification.slots, Math.max(0, Math.floor(count)));
    if (slots) settings.somersloops = slots;
  }
  return settings;
}

export function shardsFor(operation: Operation, ratio: number): number {
  const { clock } = operation;
  if (clock.kind !== 'adjustable' || ratio <= clock.withoutShardsMax) return 0;
  return Math.ceil((ratio - clock.withoutShardsMax) / clock.incrementPerShard - 1e-9);
}
