import type { FactoryResult } from '../../../packages/solver/src/plan-factory.ts';
import type { Loaded } from './game-data.ts';

export const STORAGE_MWH = 100;
export const STORAGE_CHARGE_MW = 100;

export type StorageAdvice = {
  peakMw: number;
  averageMw: number;
  generatorsForPeak: number;
  generatorsForAverage: number;
  swingMwh: number;
  swingMw: number;
  storages: number;
};

export function storageAdvice(
  loaded: Loaded,
  plan: Extract<FactoryResult, { status: 'optimal' }>,
): StorageAdvice | null {
  const plant = plan.plant;
  if (!plant || plant.generators === 0) return null;
  let swingMwh = 0;
  let swingMw = 0;
  for (const row of plan.machines) {
    const power = row.power;
    if (!power || power.averageMw === null || power.maxMw <= power.averageMw) continue;
    const operation = loaded.operations.find(
      ({ recipeId, buildingId }) => recipeId === row.recipeId && buildingId === row.buildingId,
    );
    if (!operation) continue;
    const cycleSeconds = 60 / (operation.baseCyclesPerMinute * Math.max(row.clockRatio, 1e-9));
    swingMw += power.maxMw - power.averageMw;
    swingMwh += ((power.maxMw - power.averageMw) * cycleSeconds) / 2 / 3600;
  }
  if (swingMw <= 0) return null;
  const [main, ...others] = plant.sources;
  const perGenerator = main.capacityMw / main.generators;
  const fixedMw = others.reduce((sum, { capacityMw }) => sum + capacityMw, 0);
  const averageMw = plant.peakMw - swingMw;
  const generatorsForAverage = Math.max(0, Math.ceil((averageMw - fixedMw) / perGenerator - 1e-9));
  if (generatorsForAverage >= plant.generators) return null;
  return {
    peakMw: plant.peakMw,
    averageMw,
    generatorsForPeak: plant.generators,
    generatorsForAverage,
    swingMwh,
    swingMw,
    storages: Math.max(1, Math.ceil(swingMwh / STORAGE_MWH - 1e-9), Math.ceil(swingMw / STORAGE_CHARGE_MW - 1e-9)),
  };
}
