import type { MachineRow } from '../../../packages/solver/src/schedule-machines.ts';
import { extractorsFor, type ExtractorEstimate } from './map-nodes.ts';

type Totals = { machines: number; shards: number; maxMw: number; averageMw: number | null };

export function extractionRows(
  resources: readonly { itemId: string; perMinute: number }[],
  extractors: ReadonlyMap<string, ExtractorEstimate>,
  powerUse: number,
): MachineRow[] {
  return resources.flatMap(({ itemId, perMinute }) => {
    const estimate = extractors.get(itemId);
    const machines = estimate ? extractorsFor(estimate, perMinute) : 0;
    if (!estimate || machines <= 0) return [];
    const mw = machines * estimate.mw * powerUse;
    return [
      {
        recipeId: itemId,
        buildingId: estimate.buildingId,
        machines,
        clockRatio: estimate.clock,
        utilization: perMinute / (machines * estimate.perExtractor),
        final: null,
        somersloops: 0,
        shards: machines * estimate.shards,
        power: { minMw: mw, maxMw: mw, averageMw: mw },
      },
    ];
  });
}

export function withExtraction<T extends Totals>(totals: T, rows: readonly MachineRow[]) {
  const sum = (value: (row: MachineRow) => number) => rows.reduce((total, row) => total + value(row), 0);
  const extractors = sum((row) => row.machines);
  const extractionMw = sum(({ power }) => power?.maxMw ?? 0);
  return {
    ...totals,
    machines: totals.machines + extractors,
    extractors,
    shards: totals.shards + sum((row) => row.shards),
    maxMw: totals.maxMw + extractionMw,
    averageMw: totals.averageMw === null ? null : totals.averageMw + extractionMw,
    extractionMw,
  };
}
