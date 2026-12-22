import type { loadProductionDataset, Operation } from './load-dataset.ts';
import { runMachine, type MachineRun } from './run-machine.ts';
import { scheduleMachines, type MachineRow } from './schedule-machines.ts';

type Loaded = Extract<Awaited<ReturnType<typeof loadProductionDataset>>, { ok: true }>;
type Data = Pick<Loaded, 'dataset' | 'extractionSources' | 'powerSources'>;
type Failure<Code extends string> = {
  ok: false;
  code: Code | Extract<MachineRun, { ok: false }>['code'] | 'rate.invalid';
};
type Flow = { itemId: string; perMinute: number };
export type Purity = 'impure' | 'normal' | 'pure';

type ExtractionRow = Omit<MachineRow, 'recipeId' | 'somersloops' | 'final'> & { itemId: string; purity: Purity | null };

function asOperation(
  { dataset }: Pick<Data, 'dataset'>,
  buildingId: string,
  outputs: Operation['outputs'],
  cyclesPerMinute: number,
): Operation {
  const building = dataset.buildings[buildingId];
  return {
    recipeId: buildingId,
    buildingId,
    content: 'base',
    variant: 'standard',
    recipeAvailability: { kind: 'always' },
    buildingAvailability: building.availability,
    baseCyclesPerMinute: cyclesPerMinute,
    inputs: [],
    outputs,
    requiresCapacityBound: true,
    clock: building.clock,
    amplification: building.amplification,
    power: building.activePower.kind === 'recipeVariable' ? { kind: 'unknown' } : building.activePower,
  };
}

export function scheduleExtractors(
  data: Data,
  request: {
    buildingId: string;
    itemId: string;
    perMinute: number;
    purity?: Purity;
    maxClockRatio?: number;
  },
): { ok: true; row: ExtractionRow } | Failure<'extraction.unknown' | 'extraction.purity'> {
  const source = data.extractionSources.find(
    (row) => row.buildingId === request.buildingId && row.itemId === request.itemId,
  );
  if (!source || source.placement === 'wellSatellite') return { ok: false, code: 'extraction.unknown' };
  if ((source.purityMultiplier === null) !== (request.purity === undefined))
    return { ok: false, code: 'extraction.purity' };
  const amount = source.outputPerCycle * (request.purity ? source.purityMultiplier![request.purity] : 1);
  const operation = asOperation(
    data,
    source.buildingId,
    [{ itemId: source.itemId, amount, unit: source.unit }],
    60 / source.cycleSeconds,
  );
  const result = scheduleMachines(operation, request.perMinute / amount, { maxClockRatio: request.maxClockRatio });
  if (!result.ok) return result;
  const { buildingId, machines, clockRatio, utilization, shards, power } = result.row;
  return {
    ok: true,
    row: {
      buildingId,
      itemId: source.itemId,
      purity: request.purity ?? null,
      machines,
      clockRatio,
      utilization,
      shards,
      power,
    },
  };
}

export function scheduleWell(
  data: Data,
  request: {
    itemId: string;
    perMinute: number;
    satellites: readonly Purity[];
    maxClockRatio?: number;
  },
):
  | {
      ok: true;
      row: ExtractionRow & { satellites: number };
    }
  | Failure<'extraction.unknown'>
  | { ok: false; code: 'extraction.short'; achievablePerMinute: number } {
  const source = data.extractionSources.find(
    (row) => row.placement === 'wellSatellite' && row.itemId === request.itemId,
  );
  if (!source || !request.satellites.length) return { ok: false, code: 'extraction.unknown' };
  const amount = request.satellites.reduce(
    (sum, purity) => sum + source.outputPerCycle * source.purityMultiplier![purity],
    0,
  );
  const operation = asOperation(
    data,
    source.clockOwner,
    [{ itemId: source.itemId, amount, unit: source.unit }],
    60 / source.cycleSeconds,
  );
  const result = scheduleMachines(operation, request.perMinute / amount, { maxClockRatio: request.maxClockRatio });
  if (!result.ok) return result;
  if (result.row.machines > 1) {
    const most = runMachine(operation, { clockRatio: request.maxClockRatio });
    return most.ok ? { ok: false, code: 'extraction.short', achievablePerMinute: most.outputs[0].perMinute } : most;
  }
  const { buildingId, machines, clockRatio, utilization, shards, power } = result.row;
  return {
    ok: true,
    row: {
      buildingId,
      itemId: source.itemId,
      purity: null,
      machines,
      clockRatio,
      utilization,
      shards,
      power,
      satellites: request.satellites.length,
    },
  };
}

export type GeneratorRow = {
  buildingId: string;
  fuelItemId: string;
  machines: number;
  clockRatio: number;
  shards: number;
  generatedMw: number;
  consumed: readonly Flow[];
  produced: readonly Flow[];
  dispatch: 'demandLimited' | 'nameplate';
};

export function scheduleGenerators(
  data: Data,
  request: {
    buildingId: string;
    fuelItemId: string;
    requiredMw: number;
    maxClockRatio?: number;
  },
): { ok: true; row: GeneratorRow } | Failure<'generator.unknown' | 'generator.fuel'> {
  const source = data.powerSources.find((row) => row.buildingId === request.buildingId);
  if (source?.kind !== 'fuel') return { ok: false, code: 'generator.unknown' };
  const mode = source.fuelModes.find((candidate) => candidate.fuelItemId === request.fuelItemId);
  if (!mode) return { ok: false, code: 'generator.fuel' };
  const result = scheduleMachines(asOperation(data, source.buildingId, [], source.basePowerMw), request.requiredMw, {
    maxClockRatio: request.maxClockRatio,
  });
  if (!result.ok) return result;
  const { buildingId, machines, clockRatio, shards } = result.row;
  const running = machines * clockRatio;
  const fuel = mode.baseFuelPerMinute * running;
  return {
    ok: true,
    row: {
      buildingId,
      fuelItemId: mode.fuelItemId,
      machines,
      clockRatio,
      shards,
      dispatch: source.dispatch,
      generatedMw: source.basePowerMw * running,
      consumed: [
        { itemId: mode.fuelItemId, perMinute: fuel },
        ...mode.supplementalPerMinuteAtBase.map(({ itemId, amount }) => ({ itemId, perMinute: amount * running })),
      ],
      produced: mode.outputsPerFuelUnit.map(({ itemId, amount }) => ({ itemId, perMinute: amount * fuel })),
    },
  };
}
