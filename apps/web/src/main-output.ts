import type { Operation } from '../../../packages/solver/src/load-dataset.ts';

type Made = Pick<Operation, 'recipeId' | 'outputs'>;

export function mainOutput({ recipeId, outputs }: Made, label: (id: string) => string): string | undefined {
  const name = label(recipeId).toLowerCase();
  const named = outputs
    .filter(({ itemId }) => name.includes(label(itemId).toLowerCase()))
    .sort((a, b) => label(b.itemId).length - label(a.itemId).length);
  const largest = [...outputs].sort((a, b) => b.amount - a.amount || Number(b.unit === 'm3') - Number(a.unit === 'm3'));
  return (named[0] ?? largest[0])?.itemId;
}
