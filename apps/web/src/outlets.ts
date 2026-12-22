import type { FactoryRequest, FactoryResult } from '../../../packages/solver/src/plan-factory.ts';
import { amplifyOperation } from '../../../packages/solver/src/schedule-machines.ts';
import { alternatesToTry, extraResources, usageOf, withAlternate, type Plan, type Usage } from './advice.ts';
import { plannableRecipes, type Loaded } from './game-data.ts';

export type Outlet = {
  itemId: string;
  recipeId: string;
  makes: { itemId: string; perMinute: number } | null;
  usage: Usage;
  leaves: readonly { itemId: string; perMinute: number }[];
  extraResources: readonly string[];
};
export type Attempt = {
  recipeId: string;
  makes: { itemId: string; perMinute: number } | null;
  forItem: string | null;
  request: FactoryRequest;
};

const amountOf = (rows: readonly { itemId: string; amount: number }[], itemId: string) =>
  rows.find((row) => row.itemId === itemId)?.amount ?? 0;
const tidy = (rate: number) => Number(rate.toPrecision(12));

export const withExtraTarget = (
  request: FactoryRequest,
  { itemId, perMinute }: { itemId: string; perMinute: number },
): FactoryRequest => {
  const now = request.targets.find((target) => target.itemId === itemId)?.perMinute ?? 0;
  return {
    ...request,
    targets: [
      ...request.targets.filter((target) => target.itemId !== itemId),
      { itemId, perMinute: tidy(now + perMinute) },
    ],
  };
};

export function outletsToTry(
  loaded: Loaded,
  request: FactoryRequest,
  plan: Plan,
  unlocked: ReadonlySet<string> | null,
): Attempt[] {
  if (!plan.surplus.length) return [];
  const enabled = new Set(request.recipeIds);
  const usable = plannableRecipes(loaded).filter(
    ({ recipeId, content, requiresCapacityBound }) =>
      content === 'base' && !requiresCapacityBound && (!unlocked || unlocked.has(recipeId)),
  );
  const enable = (recipeId: string) => (enabled.has(recipeId) ? request : withAlternate(request, recipeId));
  const consumers = plan.surplus.flatMap(({ itemId, perMinute }) =>
    usable.flatMap((operation) => {
      const { inputs, outputs } =
        amplifyOperation(operation, request.machines?.[operation.recipeId]?.somersloops ?? 0) ?? operation;
      const used = amountOf(inputs, itemId) - amountOf(outputs, itemId);
      const product = outputs.find((row) => row.itemId !== itemId);
      return used > 0 && product
        ? [
            {
              itemId,
              recipeId: operation.recipeId,
              makes: { itemId: product.itemId, perMinute: tidy((perMinute / used) * product.amount) },
            },
          ]
        : [];
    }),
  );
  const allowed = new Set(usable.map(({ recipeId }) => recipeId));
  const inside = new Set(
    [...alternatesToTry(loaded, request, plan), ...consumers.map(({ recipeId }) => recipeId)].filter(
      (id) => allowed.has(id) && !enabled.has(id),
    ),
  );
  return [
    ...[...inside].map((recipeId) => ({ recipeId, makes: null, forItem: null, request: enable(recipeId) })),
    ...consumers.map(({ itemId, recipeId, makes }) => ({
      recipeId,
      makes,
      forItem: itemId,
      request: withExtraTarget(enable(recipeId), makes),
    })),
  ];
}

export function largerAttempt(
  plan: Plan,
  attempt: Attempt,
  original: FactoryRequest,
  result: FactoryResult,
): Attempt | null {
  const { makes, forItem, recipeId } = attempt;
  if (!makes || !forItem || result.status !== 'optimal') return null;
  const amount = (rows: Plan['surplus']) => rows.find(({ itemId }) => itemId === forItem)?.perMinute ?? 0;
  const before = amount(plan.surplus),
    left = amount(result.surplus);
  if (left === 0 || left > before * 0.99) return null;
  const more = { ...makes, perMinute: tidy((makes.perMinute * before) / (before - left)) };
  const base = original.recipeIds.includes(recipeId) ? original : withAlternate(original, recipeId);
  return { ...attempt, makes: more, request: withExtraTarget(base, more) };
}

export function outletsFrom(
  plan: Plan,
  { recipeId, makes, forItem, request }: Attempt,
  result: FactoryResult,
): Outlet[] {
  if (result.status !== 'optimal') return [];
  const left = new Map(result.surplus.map(({ itemId, perMinute }) => [itemId, perMinute]));
  const before = new Map(plan.surplus.map(({ itemId, perMinute }) => [itemId, perMinute]));
  const leaves = result.surplus
    .filter(({ itemId, perMinute }) => perMinute > (before.get(itemId) ?? 0) * (1 + 1e-6))
    .map(({ itemId, perMinute }) => ({ itemId, perMinute }));
  return plan.surplus
    .filter(({ itemId }) => (forItem === null || forItem === itemId) && !left.has(itemId))
    .map(({ itemId }) => ({
      itemId,
      recipeId,
      makes,
      leaves,
      usage: usageOf(result, request),
      extraResources: extraResources(plan, result),
    }));
}

export function rankOutlets(outlets: readonly Outlet[], itemId: string): Outlet[] {
  const inside = new Set(outlets.filter((row) => row.itemId === itemId && !row.makes).map(({ recipeId }) => recipeId));
  return outlets
    .filter((row) => row.itemId === itemId && (!row.makes || !inside.has(row.recipeId)))
    .sort(
      (a, b) =>
        Number(a.makes !== null) - Number(b.makes !== null) ||
        a.leaves.length - b.leaves.length ||
        a.usage.resources - b.usage.resources ||
        a.usage.machines - b.usage.machines,
    );
}
