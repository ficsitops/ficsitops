import type { Loaded } from './game-data.ts';
import {
  defaultLogistics,
  extractionSetting,
  minerTiers,
  purities,
  unlockState,
  type Logistics,
  type Purity,
} from './logistics.ts';
import { availableCarriers } from './transport.ts';
import type { MiningEstimate } from '../../../packages/solver/src/plan-factory.ts';

export type NodeCounts = Readonly<Record<Purity, number>>;
type Placement = 'node' | 'wellSatellite';

export const DEFAULT_WORLD: readonly {
  itemId: string;
  placement: Placement;
  count: NodeCounts;
  wells?: number;
}[] = [
  { itemId: 'Desc_OreIron_C', placement: 'node', count: { impure: 39, normal: 42, pure: 46 } },
  { itemId: 'Desc_OreCopper_C', placement: 'node', count: { impure: 13, normal: 29, pure: 13 } },
  { itemId: 'Desc_Stone_C', placement: 'node', count: { impure: 15, normal: 50, pure: 29 } },
  { itemId: 'Desc_Coal_C', placement: 'node', count: { impure: 15, normal: 31, pure: 16 } },
  { itemId: 'Desc_OreGold_C', placement: 'node', count: { impure: 0, normal: 9, pure: 8 } },
  { itemId: 'Desc_RawQuartz_C', placement: 'node', count: { impure: 3, normal: 7, pure: 7 } },
  { itemId: 'Desc_Sulfur_C', placement: 'node', count: { impure: 6, normal: 5, pure: 5 } },
  { itemId: 'Desc_OreBauxite_C', placement: 'node', count: { impure: 5, normal: 6, pure: 6 } },
  { itemId: 'Desc_OreUranium_C', placement: 'node', count: { impure: 3, normal: 2, pure: 0 } },
  { itemId: 'Desc_SAM_C', placement: 'node', count: { impure: 10, normal: 6, pure: 3 } },
  { itemId: 'Desc_LiquidOil_C', placement: 'node', count: { impure: 10, normal: 12, pure: 8 } },
  { itemId: 'Desc_LiquidOil_C', placement: 'wellSatellite', count: { impure: 8, normal: 6, pure: 4 }, wells: 3 },
  { itemId: 'Desc_NitrogenGas_C', placement: 'wellSatellite', count: { impure: 2, normal: 7, pure: 36 }, wells: 6 },
];

export type NodeSetting = {
  mode: 'off' | 'world' | 'mine';
  mine: Readonly<Record<string, NodeCounts>>;
};
export const noNodes: NodeSetting = { mode: 'off', mine: {} };
export const nodeKey = (itemId: string, placement: Placement) => `${itemId}/${placement}`;

export type NodeCap = {
  itemId: string;
  perMinute: number;
  extractor: string | null;
  clock: number;
  perNode: Readonly<Record<Purity, number>>;
  placement: Placement;
  count: NodeCounts;
};

type Source = Loaded['extractionSources'][number];

function extractionRules(loaded: Loaded, completed: ReadonlySet<string> | null, logistics: Logistics) {
  const { dataset } = loaded;
  const { unlocked, overclock } = unlockState(loaded, completed);
  const carriers = availableCarriers(loaded, completed, logistics);
  const clockOf = ({ itemId, buildingId, clockOwner }: Source, usual: 'highest' | 'base') => {
    const clock = dataset.buildings[clockOwner ?? buildingId]?.clock;
    if (clock?.kind !== 'adjustable') return 1;
    if (!overclock) return clock.withoutShardsMax;
    const chosen = extractionSetting(logistics, itemId).clock;
    if (chosen === undefined) return usual === 'highest' ? clock.ratio.max : 1;
    return Math.min(clock.ratio.max, Math.max(clock.ratio.min, chosen));
  };
  const shardsAt = (owner: string, ratio: number) => {
    const clock = dataset.buildings[owner]?.clock;
    return clock?.kind === 'adjustable'
      ? Math.max(0, Math.ceil((ratio - clock.withoutShardsMax) / clock.incrementPerShard - 1e-9))
      : 0;
  };
  return {
    clockOf,
    shardsAt,
    carry: (itemId: string) => carriers[dataset.items[itemId].unit].at(-1)?.perMinute ?? 0,
    usable: (source: Source) => {
      if (!unlocked(source.buildingId) || !unlocked(source.clockOwner ?? source.buildingId)) return false;
      const { miner } = extractionSetting(logistics, source.itemId);
      const limit = minerTiers(loaded, source.itemId).find(({ buildingId }) => buildingId === miner)?.perMinute;
      return source.placement !== 'node' || limit === undefined || source.baseOutputPerMinute <= limit;
    },
  };
}

export function nodeCaps(
  loaded: Loaded,
  completed: ReadonlySet<string> | null,
  setting: NodeSetting,
  logistics: Logistics = defaultLogistics,
): NodeCap[] {
  if (setting.mode === 'off') return [];
  const { dataset } = loaded;
  const { clockOf, carry, usable } = extractionRules(loaded, completed, logistics);

  return DEFAULT_WORLD.flatMap(({ itemId, placement, count: world }) => {
    if (!dataset.items[itemId]) return [];
    const count =
      setting.mode === 'world'
        ? world
        : (setting.mine[nodeKey(itemId, placement)] ?? { impure: 0, normal: 0, pure: 0 });
    let best: { extractor: string; clock: number; perNode: Record<Purity, number> } | null = null;
    for (const source of loaded.extractionSources) {
      if (source.itemId !== itemId || source.placement !== placement || !usable(source)) continue;
      const ratio = clockOf(source, 'highest');
      const perNode = Object.fromEntries(
        purities.map((purity) => [
          purity,
          Math.min(source.baseOutputPerMinute * (source.purityMultiplier?.[purity] ?? 1) * ratio, carry(itemId)),
        ]),
      ) as Record<Purity, number>;
      if (!best || perNode.pure > best.perNode.pure) best = { extractor: source.buildingId, clock: ratio, perNode };
    }
    const perNode = best?.perNode ?? { impure: 0, normal: 0, pure: 0 };
    return [
      {
        itemId,
        placement,
        count,
        extractor: best?.extractor ?? null,
        clock: best?.clock ?? 1,
        perNode,
        perMinute: count.impure * perNode.impure + count.normal * perNode.normal + count.pure * perNode.pure,
      },
    ];
  });
}

export function capByItem(caps: readonly NodeCap[]) {
  const total = new Map<string, number>();
  for (const { itemId, perMinute } of caps) total.set(itemId, (total.get(itemId) ?? 0) + perMinute);
  return total;
}

export type ExtractorEstimate = MiningEstimate & { clock: number; shards: number; purity: Purity | null };

export function extractorEstimates(
  loaded: Loaded,
  completed: ReadonlySet<string> | null,
  logistics: Logistics = defaultLogistics,
): ExtractorEstimate[] {
  const { dataset } = loaded;
  const { clockOf, shardsAt, carry, usable } = extractionRules(loaded, completed, logistics);
  const best = new Map<string, ExtractorEstimate>();
  const wells = new Map<string, ExtractorEstimate>();
  for (const source of loaded.extractionSources) {
    const { itemId, buildingId, placement, purityMultiplier, baseOutputPerMinute } = source;
    const owner = source.clockOwner ?? buildingId;
    const power = dataset.buildings[owner]?.activePower;
    if (power?.kind !== 'fixed' || !usable(source)) continue;
    const clock = clockOf(source, 'base');
    const mw = power.baseMw * clock ** power.clockExponent;
    const shards = shardsAt(owner, clock);
    const perSource = (purity: Purity) =>
      Math.min(baseOutputPerMinute * clock * (purityMultiplier?.[purity] ?? 1), carry(itemId));
    if (placement === 'wellSatellite') {
      const world = DEFAULT_WORLD.find((row) => row.itemId === itemId && row.placement === placement);
      if (!world?.wells || !source.clockOwner) continue;
      const total = purities.reduce((sum, purity) => sum + world.count[purity] * perSource(purity), 0);
      if (total > 0)
        wells.set(itemId, {
          itemId,
          buildingId: owner,
          perExtractor: total / world.wells,
          mw,
          clock,
          shards,
          purity: null,
        });
      continue;
    }
    const purity = purityMultiplier ? (extractionSetting(logistics, itemId).purity ?? 'normal') : null;
    const perExtractor = perSource(purity ?? 'normal');
    if (perExtractor > (best.get(itemId)?.perExtractor ?? 0))
      best.set(itemId, { itemId, buildingId, perExtractor, mw, clock, shards, purity });
  }
  return [...best.values(), ...[...wells.values()].filter(({ itemId }) => !best.has(itemId))];
}

export const extractorsFor = ({ perExtractor }: Pick<ExtractorEstimate, 'perExtractor'>, perMinute: number) =>
  Math.ceil(perMinute / perExtractor - 1e-9);
