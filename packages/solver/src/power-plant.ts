import type { LinearSolver } from './linear-program.ts';
import type { loadProductionDataset } from './load-dataset.ts';
import type { FactoryRequest, FactoryResult } from './plan-factory.ts';

type Loaded = Extract<Awaited<ReturnType<typeof loadProductionDataset>>, { ok: true }>;
type Optimal = Extract<FactoryResult, { status: 'optimal' }>;

export type PowerChoice = { buildingId: string; fuelItemId: string; also?: readonly FixedPower[] } & Clocked;
export type FixedPower = { buildingId: string; fuelItemId: string; generators: number } & Clocked;
type Clocked = { clock?: number };
export type PowerSource = {
  buildingId: string;
  fuelItemId: string;
  generators: number;
  clock: number;
  shards: number;
  capacityMw: number;
  burns: readonly { itemId: string; perMinute: number }[];
  waste: readonly { itemId: string; perMinute: number }[];
};
export type PowerPlant = Omit<PowerChoice, 'also'> & {
  generators: number;
  capacityMw: number;
  shards: number;
  peakMw: number;
  burns: readonly { itemId: string; perMinute: number }[];
  waterExtractors: number;
  waste: readonly { itemId: string; perMinute: number }[];
  sources: readonly PowerSource[];
  mining: readonly { itemId: string; buildingId: string; count: number; mw: number }[];
  leftOut: readonly string[];
};

const MOST_GENERATORS = 100_000;
const WATER = 'Desc_Water_C';

export function powerItself(
  loaded: Loaded,
  request: FactoryRequest,
  solve: LinearSolver,
  plan: (loaded: Loaded, request: FactoryRequest, solve: LinearSolver) => FactoryResult,
): FactoryResult {
  const choice = request.power!;
  const wanted = [
    { ...choice, generators: null as number | null },
    ...(choice.also ?? []).filter(({ generators }) => generators > 0),
  ];
  type FuelSource = Extract<Loaded['powerSources'][number], { kind: 'fuel' }>;
  const kinds: {
    source: (typeof wanted)[number];
    generator: FuelSource;
    mode: FuelSource['fuelModes'][number];
    clock: number;
    shards: number;
    mw: number;
  }[] = [];
  for (const source of wanted) {
    const generator = loaded.powerSources.find((candidate) => candidate.buildingId === source.buildingId);
    const mode =
      generator?.kind === 'fuel'
        ? generator.fuelModes.find(({ fuelItemId }) => fuelItemId === source.fuelItemId)
        : undefined;
    if (!generator || generator.kind !== 'fuel' || !mode) {
      return {
        status: 'invalid',
        diagnostics: [
          { code: 'plan.power', path: 'power', message: `${source.buildingId} cannot burn ${source.fuelItemId}` },
        ],
      };
    }
    const limits = loaded.dataset.buildings[source.buildingId]?.clock;
    const clock =
      limits?.kind === 'adjustable' ? Math.min(limits.ratio.max, Math.max(limits.ratio.min, source.clock ?? 1)) : 1;
    const shards =
      limits?.kind === 'adjustable' && clock > limits.withoutShardsMax
        ? Math.ceil((clock - limits.withoutShardsMax) / limits.incrementPerShard - 1e-9)
        : 0;
    kinds.push({ source, generator, mode, clock, shards, mw: generator.basePowerMw * clock });
  }
  const [main, ...fixed] = kinds;
  const fixedMw = fixed.reduce((sum, { source, mw }) => sum + source.generators! * mw, 0);
  const pump = loaded.extractionSources.find(({ itemId, placement }) => itemId === WATER && placement === 'waterBody');
  const pumpPower = pump && loaded.dataset.buildings[pump.buildingId].activePower;
  const pumping = request.mining?.find(({ itemId }) => itemId === WATER);
  const pumpMw = pumping?.mw ?? (pumpPower?.kind === 'fixed' ? pumpPower.baseMw : 0);
  const pumpRate = pumping?.perExtractor ?? pump?.baseOutputPerMinute;
  const estimated = new Set((request.mining ?? []).map(({ itemId }) => itemId));
  const leftOutOf = (result: Optimal) => {
    const used = new Set(result.resources.filter(({ perMinute }) => perMinute > 0).map(({ itemId }) => itemId));
    return [
      ...new Set(
        loaded.extractionSources
          .filter(
            ({ itemId, placement }) =>
              used.has(itemId) && itemId !== WATER && !(placement !== 'waterBody' && estimated.has(itemId)),
          )
          .map(({ buildingId }) => buildingId),
      ),
    ];
  };
  const miningOf = (result: Optimal) =>
    (request.mining ?? []).flatMap(({ itemId, buildingId, perExtractor, mw }) => {
      if (itemId === WATER) return [];
      const used = result.resources.find((row) => row.itemId === itemId)?.perMinute ?? 0;
      const count = used > 0 && perExtractor > 0 ? Math.ceil(used / perExtractor - 1e-9) : 0;
      return count > 0 ? [{ itemId, buildingId, count, mw: count * mw }] : [];
    });
  const plain: FactoryRequest = { ...request, power: undefined };

  const sourcesFor = (generators: number, peakMw: number): PowerSource[] => {
    const capacity = fixedMw + generators * main.mw;
    const load = capacity > 0 ? Math.min(1, peakMw / capacity) : 0;
    return kinds.map(({ source, generator, mode, clock, shards, mw }) => {
      const count = source.generators ?? generators;
      const share = (generator.dispatch === 'nameplate' ? count : count * load) * clock;
      const burns = [
        { itemId: mode.fuelItemId, perMinute: mode.baseFuelPerMinute * share },
        ...mode.supplementalPerMinuteAtBase.map(({ itemId, amount }) => ({ itemId, perMinute: amount * share })),
      ].filter(({ perMinute }) => perMinute > 0);
      const fuel = burns.find(({ itemId }) => itemId === mode.fuelItemId)?.perMinute ?? 0;
      return {
        buildingId: source.buildingId,
        fuelItemId: source.fuelItemId,
        generators: count,
        clock,
        shards: count * shards,
        capacityMw: count * mw,
        burns,
        waste: mode.outputsPerFuelUnit
          .map(({ itemId, amount }) => ({ itemId, perMinute: amount * fuel }))
          .filter(({ perMinute }) => perMinute > 0),
      };
    });
  };
  const together = (rows: readonly { itemId: string; perMinute: number }[]) => {
    const sums = new Map<string, number>();
    for (const { itemId, perMinute } of rows) sums.set(itemId, (sums.get(itemId) ?? 0) + perMinute);
    return [...sums].map(([itemId, perMinute]) => ({ itemId, perMinute }));
  };
  const withBurns = (rows: readonly { itemId: string; perMinute: number }[]): FactoryRequest => {
    const targets = new Map(plain.targets.map(({ itemId, perMinute }) => [itemId, perMinute]));
    for (const { itemId, perMinute } of rows) targets.set(itemId, (targets.get(itemId) ?? 0) + perMinute);
    return { ...plain, targets: [...targets].map(([itemId, perMinute]) => ({ itemId, perMinute })) };
  };
  const waterUsed = (result: Optimal) => result.resources.find(({ itemId }) => itemId === WATER)?.perMinute ?? 0;
  const demandLimited = kinds.some(({ generator }) => generator.dispatch !== 'nameplate');

  let generators = 0;
  let peakMw = 0;
  for (;;) {
    const sources = sourcesFor(generators, peakMw);
    const burns = together(sources.flatMap(({ burns: rows }) => rows));
    const result = plan(loaded, withBurns(burns), solve);
    if (result.status !== 'optimal') return result;
    const extractors = pumpRate ? Math.ceil(waterUsed(result) / pumpRate - 1e-9) : 0;
    const mining = miningOf(result);
    const peak = result.totals.maxMw + extractors * pumpMw + mining.reduce((sum, { mw }) => sum + mw, 0);
    const needed = Math.ceil(Math.max(0, peak - fixedMw) / main.mw - 1e-9);
    const settled = !demandLimited || Math.abs(peak - peakMw) <= peak * 1e-9;
    if (needed <= generators && settled) {
      const shards = sources.reduce((sum, source) => sum + source.shards, 0);
      return {
        ...result,
        totals: { ...result.totals, shards: result.totals.shards + shards },
        plant: {
          buildingId: choice.buildingId,
          fuelItemId: choice.fuelItemId,
          generators,
          ...(choice.clock !== undefined && { clock: main.clock }),
          shards,
          capacityMw: fixedMw + generators * main.mw,
          peakMw: peak,
          burns,
          waterExtractors: extractors,
          mining,
          leftOut: leftOutOf(result),
          waste: together(sources.flatMap(({ waste }) => waste)),
          sources,
        },
      };
    }
    if (needed > MOST_GENERATORS)
      return {
        status: 'failed',
        message: 'This plan cannot power itself: its generators need more power than they make',
      };
    generators = Math.max(generators, needed);
    peakMw = peak;
  }
}
