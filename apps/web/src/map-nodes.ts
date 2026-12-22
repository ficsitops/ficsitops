import { evaluateProgression } from '../../../packages/solver/src/progression.ts';
import type { Loaded } from './game-data.ts';
import type { MiningEstimate } from '../../../packages/solver/src/plan-factory.ts';

export type Purity = 'impure' | 'normal' | 'pure';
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

export function nodeCaps(loaded: Loaded, completed: ReadonlySet<string> | null, setting: NodeSetting): NodeCap[] {
  if (setting.mode === 'off') return [];
  const { dataset } = loaded;
  const progress = completed && evaluateProgression(dataset, { completedSchematicIds: [...completed] });
  if (progress && !progress.ok) throw new Error(progress.diagnostics[0].message);
  const unlocked = (buildingId: string) => !progress || progress.buildings[buildingId] === 'unlocked';
  const overclock =
    !progress || progress.completedWithGrants.some((id) => dataset.schematics[id]?.capabilities.includes('overclock'));
  const carriers = dataset.transport.filter(({ buildingId }) => unlocked(buildingId));
  const fastest = (unit: string) =>
    Math.max(
      0,
      ...carriers.flatMap((row) =>
        unit === 'm3'
          ? row.kind === 'pipe'
            ? [row.nominalM3PerMinute]
            : []
          : row.kind === 'belt'
            ? [row.nominalItemsPerMinute]
            : [],
      ),
    );

  return DEFAULT_WORLD.flatMap(({ itemId, placement, count: world }) => {
    if (!dataset.items[itemId]) return [];
    const count =
      setting.mode === 'world'
        ? world
        : (setting.mine[nodeKey(itemId, placement)] ?? { impure: 0, normal: 0, pure: 0 });
    let best: { extractor: string; clock: number; perNode: Record<Purity, number> } | null = null;
    for (const source of loaded.extractionSources) {
      if (source.itemId !== itemId || source.placement !== placement || !unlocked(source.buildingId)) continue;
      const clock = dataset.buildings[source.clockOwner ?? source.buildingId]?.clock;
      const ratio = clock?.kind === 'adjustable' ? (overclock ? clock.ratio.max : clock.withoutShardsMax) : 1;
      const carry = fastest(dataset.items[itemId].unit);
      const perNode = Object.fromEntries(
        (['impure', 'normal', 'pure'] as const).map((purity) => [
          purity,
          Math.min(source.baseOutputPerMinute * (source.purityMultiplier?.[purity] ?? 1) * ratio, carry),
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

export function miningEstimates(loaded: Loaded, completed: ReadonlySet<string> | null): MiningEstimate[] {
  const { dataset } = loaded;
  const progress = completed && evaluateProgression(dataset, { completedSchematicIds: [...completed] });
  const unlocked = (buildingId: string) => !progress || !progress.ok || progress.buildings[buildingId] === 'unlocked';
  const best = new Map<string, MiningEstimate>();
  for (const source of loaded.extractionSources) {
    if (source.placement !== 'node' || !unlocked(source.buildingId)) continue;
    const power = dataset.buildings[source.buildingId]?.activePower;
    if (power?.kind !== 'fixed') continue;
    const perExtractor = source.baseOutputPerMinute * (source.purityMultiplier?.normal ?? 1);
    const known = best.get(source.itemId);
    if (!known || perExtractor > known.perExtractor)
      best.set(source.itemId, { itemId: source.itemId, buildingId: source.buildingId, perExtractor, mw: power.baseMw });
  }
  for (const source of loaded.extractionSources) {
    const world = DEFAULT_WORLD.find(
      ({ itemId, placement }) => itemId === source.itemId && placement === 'wellSatellite',
    );
    const owner = 'clockOwner' in source ? source.clockOwner : undefined;
    if (
      source.placement !== 'wellSatellite' ||
      best.has(source.itemId) ||
      !world?.wells ||
      !owner ||
      !unlocked(source.buildingId) ||
      !unlocked(owner)
    )
      continue;
    const power = dataset.buildings[owner]?.activePower;
    if (power?.kind !== 'fixed') continue;
    const purity = source.purityMultiplier ?? { impure: 1, normal: 1, pure: 1 };
    const total = (['impure', 'normal', 'pure'] as const).reduce(
      (sum, key) => sum + world.count[key] * source.baseOutputPerMinute * purity[key],
      0,
    );
    if (total > 0)
      best.set(source.itemId, {
        itemId: source.itemId,
        buildingId: owner,
        perExtractor: total / world.wells,
        mw: power.baseMw,
      });
  }
  return [...best.values()];
}
