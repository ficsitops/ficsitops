import type { ManufacturingDatasetV1 } from './dataset-schema.ts';

type TransportCost =
  | {
      kind: 'known';
      segments: number;
      costs: readonly { itemId: string; amount: number; unit: 'item' | 'm3' }[];
    }
  | { kind: 'unknownCost' | 'unknownTransport' | 'selectAlternative' | 'unknownAlternative' | 'invalidLength' };

export function estimateTransportRun(
  dataset: ManufacturingDatasetV1,
  run: { buildingId: string; lengthMeters: number; recipeId?: string },
): TransportCost {
  if (!Number.isFinite(run.lengthMeters) || run.lengthMeters < 0) return { kind: 'invalidLength' };
  const transport = dataset.transport.find(({ buildingId }) => buildingId === run.buildingId);
  if (!transport) return { kind: 'unknownTransport' };
  if (run.lengthMeters === 0) return { kind: 'known', segments: 0, costs: [] };
  const alternatives = transport.segmentCosts;
  if (!alternatives.length) return { kind: 'unknownCost' };
  if (alternatives.length > 1 && !run.recipeId) return { kind: 'selectAlternative' };
  const choice = run.recipeId ? alternatives.find(({ recipeId }) => recipeId === run.recipeId) : alternatives[0];
  if (!choice) return { kind: 'unknownAlternative' };
  const segments = Math.max(1, Math.round(run.lengthMeters / choice.metersPerSegment));
  if (!Number.isSafeInteger(segments)) return { kind: 'invalidLength' };
  const costs = choice.costs.map(({ itemId, amount }) => ({
    itemId,
    amount: segments * amount,
    unit: dataset.items[itemId].unit,
  }));
  return { kind: 'known', segments, costs };
}
