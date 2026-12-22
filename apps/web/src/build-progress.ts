import type { MachineRow } from '../../../packages/solver/src/schedule-machines.ts';
import type { Loaded } from './game-data.ts';

type Station = Pick<MachineRow, 'recipeId' | 'buildingId'>;
export type Built = Readonly<Record<string, number>>;
export const builtKey = ({ recipeId, buildingId }: Station) => `${recipeId}/${buildingId}`;
export const recipeOfKey = (key: string) => key.split('/')[0];
export const builtCount = (built: Built, row: Station) => built[builtKey(row)] ?? 0;
export const unplacedCounts = (built: Built) =>
  Object.entries(built).filter(([key, count]) => !key.includes('/') && count > 0);

export function withBuilt(built: Built, row: Station, count: number): Built {
  return {
    ...Object.fromEntries(Object.entries(built).filter(([key]) => key !== row.recipeId)),
    [builtKey(row)]: count,
  };
}

export function buildProgress(rows: readonly MachineRow[], built: Built) {
  const done = (row: MachineRow) => Math.min(row.machines, builtCount(built, row));
  return {
    rows: rows.length,
    finishedRows: rows.filter((row) => done(row) === row.machines).length,
    machines: rows.reduce((sum, row) => sum + row.machines, 0),
    builtMachines: rows.reduce((sum, row) => sum + done(row), 0),
  };
}

export function remainingMaterials(
  rows: readonly MachineRow[],
  built: Built,
  { buildings }: Pick<Loaded['dataset'], 'buildings'>,
) {
  const items = new Map<string, number>();
  const unknown = new Set<string>();
  for (const row of rows) {
    const { buildingId, machines } = row;
    const left = machines - builtCount(built, row);
    if (left <= 0) continue;
    const options = buildings[buildingId].construction;
    if (options.length !== 1) unknown.add(buildingId);
    else {
      const [{ costs, outputCount }] = options;
      const times = Math.ceil(left / outputCount);
      for (const { itemId, amount } of costs) items.set(itemId, (items.get(itemId) ?? 0) + amount * times);
    }
  }
  return { items: [...items].map(([itemId, amount]) => ({ itemId, amount })), unknown: [...unknown] };
}
