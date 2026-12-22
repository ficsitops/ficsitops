import { planFactory, type FactoryResult } from '../../../packages/solver/src/plan-factory.ts';
import type { LinearSolver } from '../../../packages/solver/src/linear-program.ts';
import type { Operation } from '../../../packages/solver/src/load-dataset.ts';
import {
  defaultDraft,
  draftRequest,
  labelFor,
  newRow,
  plannableRecipes,
  type Loaded,
  type Names,
} from '../src/game-data.ts';
import { mainOutput } from '../src/main-output.ts';

export type Plan = Extract<FactoryResult, { status: 'optimal' }>;
export type CatalogItem = {
  id: string;
  name: string;
  slug: string;
  resource: boolean;
  recipes: readonly Operation[];
  usedIn: readonly Operation[];
  example: { perMinute: number; plan: Plan } | null;
};
export type Catalog = {
  loaded: Loaded;
  items: readonly CatalogItem[];
  byId: ReadonlyMap<string, CatalogItem>;
  label: (id: string) => string;
};

export const slugOf = (name: string) =>
  name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/[\s-]+/g, '-');

const standardFirst = (a: Operation, b: Operation) =>
  Number(a.variant === 'alternate') - Number(b.variant === 'alternate');

export const ratePerMinute = (operation: Operation, side: 'inputs' | 'outputs', itemId: string) =>
  (operation[side].find((row) => row.itemId === itemId)?.amount ?? 0) * operation.baseCyclesPerMinute;

function solveExample(
  loaded: Loaded,
  solve: LinearSolver,
  itemId: string,
  recipes: readonly Operation[],
  label: (id: string) => string,
) {
  const main = recipes.find(
    ({ recipeId, variant, outputs }) => variant === 'standard' && mainOutput({ recipeId, outputs }, label) === itemId,
  );
  if (!main || loaded.dataset.items[itemId].resource) return null;
  const perMinute = Number(ratePerMinute(main, 'outputs', itemId).toFixed(4));
  const draft = { ...defaultDraft(loaded), targets: [newRow(itemId, String(perMinute))] };
  const { request } = draftRequest(loaded, draft);
  const plan = request && planFactory(loaded, request, solve);
  return plan?.status === 'optimal' ? { perMinute, plan } : null;
}

export function buildCatalog(loaded: Loaded, names: Names | null, solve: LinearSolver): Catalog {
  const label = (id: string) => labelFor(names, id);
  const operations = plannableRecipes(loaded);
  const makes = (operation: Operation, itemId: string) => mainOutput(operation, label) === itemId;
  const slugs = new Set<string>();
  const items = Object.entries(loaded.dataset.items)
    .map(([id, { resource }]): CatalogItem => {
      const recipes = operations.filter(({ outputs }) => outputs.some(({ itemId }) => itemId === id));
      return {
        id,
        name: label(id),
        slug: slugOf(label(id)),
        resource,
        recipes: recipes.sort((a, b) => standardFirst(a, b) || Number(makes(b, id)) - Number(makes(a, id))),
        usedIn: operations.filter(({ inputs }) => inputs.some(({ itemId }) => itemId === id)).sort(standardFirst),
        example: solveExample(loaded, solve, id, recipes, label),
      };
    })
    .filter(({ resource, recipes, slug }) => {
      if (!slug || slugs.has(slug) || (!resource && recipes.length === 0)) return false;
      slugs.add(slug);
      return true;
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  return { loaded, items, byId: new Map(items.map((item) => [item.id, item])), label };
}
