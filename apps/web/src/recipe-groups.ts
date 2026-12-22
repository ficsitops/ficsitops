import type { Operation } from '../../../packages/solver/src/load-dataset';
import { mainOutput } from './main-output.ts';

export type RecipeLine = { itemId: string; perMinute: number };
export type RecipeEntry = {
  id: string;
  label: string;
  alternate: boolean;
  buildingId: string;
  inputs: RecipeLine[];
  outputs: RecipeLine[];
};
export type RecipeGroup = { itemId: string; label: string; recipes: RecipeEntry[] };

export function groupRecipes(
  operations: readonly Operation[],
  alternates: ReadonlySet<string>,
  label: (id: string) => string,
): RecipeGroup[] {
  const groups = new Map<string, RecipeEntry[]>();
  for (const operation of operations) {
    const main = mainOutput(operation, label);
    if (!main) continue;
    const line = ({ itemId, amount }: { itemId: string; amount: number }) => ({
      itemId,
      perMinute: amount * operation.baseCyclesPerMinute,
    });
    const entry: RecipeEntry = {
      id: operation.recipeId,
      label: label(operation.recipeId),
      alternate: alternates.has(operation.recipeId),
      buildingId: operation.buildingId,
      inputs: operation.inputs.map(line),
      outputs: operation.outputs.map(line),
    };
    groups.set(main, [...(groups.get(main) ?? []), entry]);
  }
  return [...groups]
    .map(([itemId, recipes]) => ({
      itemId,
      label: label(itemId),
      recipes: recipes.sort((a, b) => Number(a.alternate) - Number(b.alternate) || a.label.localeCompare(b.label)),
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export function findRecipes(
  groups: readonly RecipeGroup[],
  query: string,
  label: (id: string) => string,
): RecipeGroup[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...groups];
  const matches = (text: string) => words.every((word) => text.includes(word));
  return groups.flatMap((group) => {
    if (matches(group.label.toLowerCase())) return [group];
    const recipes = group.recipes.filter((recipe) =>
      matches(
        [
          recipe.label,
          ...recipe.inputs.map(({ itemId }) => label(itemId)),
          ...recipe.outputs.map(({ itemId }) => label(itemId)),
        ]
          .join(' ')
          .toLowerCase(),
      ),
    );
    return recipes.length ? [{ ...group, recipes }] : [];
  });
}
