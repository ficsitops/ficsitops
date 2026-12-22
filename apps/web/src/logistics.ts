import { evaluateProgression } from '../../../packages/solver/src/progression.ts';
import type { Loaded, PlanDraft } from './game-data.ts';

export const purities = ['impure', 'normal', 'pure'] as const;
export type Purity = (typeof purities)[number];
export type ExtractionSetting = { miner?: string; purity?: Purity; clock?: number };
export type Logistics = {
  belt: string | null;
  pipe: string | null;
  sameTier: boolean;
  all: ExtractionSetting;
  resources: Readonly<Record<string, ExtractionSetting>>;
};
export const defaultLogistics: Logistics = { belt: null, pipe: null, sameTier: false, all: {}, resources: {} };

export type TransportKind = 'belt' | 'pipe';
export type Tier = { buildingId: string; perMinute: number };

export function unlockState({ dataset }: Loaded, completed: PlanDraft['completed']) {
  const progress = completed && evaluateProgression(dataset, { completedSchematicIds: [...completed] });
  if (progress && !progress.ok) throw new Error(progress.diagnostics[0].message);
  return {
    unlocked: (buildingId: string) => !progress || progress.buildings[buildingId] === 'unlocked',
    overclock:
      !progress ||
      progress.completedWithGrants.some((id) => dataset.schematics[id]?.capabilities.includes('overclock')),
  };
}

const byRate = (a: Tier, b: Tier) => a.perMinute - b.perMinute;

const plainestFirst = (a: Tier, b: Tier) =>
  a.buildingId.length - b.buildingId.length || (a.buildingId < b.buildingId ? -1 : 1);

export function transportTiers(
  { dataset }: Loaded,
  kind: TransportKind,
  usable: (id: string) => boolean = () => true,
): Tier[] {
  const rows = dataset.transport
    .flatMap((row): Tier[] => {
      if (row.kind !== kind || !usable(row.buildingId)) return [];
      return [
        {
          buildingId: row.buildingId,
          perMinute: row.kind === 'pipe' ? row.nominalM3PerMinute : row.nominalItemsPerMinute,
        },
      ];
    })
    .sort(plainestFirst);
  return rows
    .filter(({ perMinute }, index) => rows.findIndex((row) => row.perMinute === perMinute) === index)
    .sort(byRate);
}

export function chosenTiers(loaded: Loaded, kind: TransportKind, usable: (id: string) => boolean, setting: Logistics) {
  const limit = transportTiers(loaded, kind).find(({ buildingId }) => buildingId === setting[kind])?.perMinute;
  const tiers = transportTiers(loaded, kind, usable).filter(({ perMinute }) => perMinute <= (limit ?? Infinity));
  return setting.sameTier ? tiers.slice(-1) : tiers;
}

export function minerTiers({ extractionSources }: Loaded, itemId?: string): Tier[] {
  const sources = extractionSources.filter(
    (source) => source.placement === 'node' && source.unit === 'item' && (!itemId || source.itemId === itemId),
  );
  return [
    ...new Map(
      sources.map(({ buildingId, baseOutputPerMinute }) => [
        buildingId,
        { buildingId, perMinute: baseOutputPerMinute },
      ]),
    ).values(),
  ].sort(byRate);
}

export const extractionSetting = ({ all, resources }: Logistics, itemId: string): ExtractionSetting => ({
  ...all,
  ...resources[itemId],
});

export function withResource(logistics: Logistics, itemId: string, part: ExtractionSetting): Logistics {
  const { [itemId]: before, ...others } = logistics.resources;
  const setting = withSetting(before ?? {}, part);
  return { ...logistics, resources: Object.keys(setting).length ? { ...others, [itemId]: setting } : others };
}

export const withSetting = (before: ExtractionSetting, part: ExtractionSetting): ExtractionSetting =>
  Object.fromEntries(Object.entries({ ...before, ...part }).filter(([, value]) => value !== undefined));
