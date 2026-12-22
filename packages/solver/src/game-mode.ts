import type { loadProductionDataset, Operation } from './load-dataset.ts';

type Loaded = Extract<Awaited<ReturnType<typeof loadProductionDataset>>, { ok: true }>;

export type GameMode = { partsCost?: number; power?: number };

const halfUp = (value: number) => Math.floor(value + 0.5 + 1e-9);

export function applyGameMode(loaded: Loaded, mode: GameMode | undefined): Loaded {
  const parts = mode?.partsCost ?? 1;
  const power = mode?.power ?? 1;
  if (parts === 1 && power === 1) return loaded;
  const scaleInput = ({ itemId, amount, unit }: Operation['inputs'][number]) => ({
    itemId,
    unit,
    amount: unit === 'm3' ? Math.max(1, halfUp(amount * 1000 * parts)) / 1000 : Math.max(1, halfUp(amount * parts)),
  });
  const scalePower = (draw: Operation['power']): Operation['power'] =>
    draw.kind === 'fixed'
      ? { ...draw, baseMw: draw.baseMw * power }
      : draw.kind === 'recipeVariable'
        ? { ...draw, constantMw: draw.constantMw * power, spanMw: draw.spanMw * power }
        : draw;
  const operations = loaded.operations.map((operation) => ({
    ...operation,
    inputs: parts !== 1 && operation.partsCost ? operation.inputs.map(scaleInput) : operation.inputs,
    power: scalePower(operation.power),
  }));
  const buildings = Object.fromEntries(
    Object.entries(loaded.dataset.buildings).map(([id, building]) => [
      id,
      {
        ...building,
        activePower:
          building.activePower.kind === 'fixed'
            ? { ...building.activePower, baseMw: building.activePower.baseMw * power }
            : building.activePower,
      },
    ]),
  );
  return { ...loaded, operations, dataset: { ...loaded.dataset, buildings } };
}
