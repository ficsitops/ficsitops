import type { Loaded } from './game-data.ts';

export type GoalKind = 'milestone' | 'research' | 'building';
type Amount = { itemId: string; amount: number };
export const COST_NAMES: Readonly<Record<string, string>> = {
  Desc_ResourceSinkCoupon_C: 'FICSIT Coupon',
  Desc_HardDrive_C: 'Hard Drive',
};

export type Goal = {
  id: string;
  kind: GoalKind;
  tier: number | null;
  whole: boolean;
  costs: readonly Amount[];
  missing: number;
};

const goalKinds: Partial<Record<Loaded['dataset']['schematics'][string]['kind'], GoalKind>> = {
  tutorial: 'milestone',
  milestone: 'milestone',
  mam: 'research',
};

type Prerequisites = Loaded['dataset']['schematics'][string]['prerequisites'];
const isSeasonal = (rule: Prerequisites): boolean =>
  rule.kind === 'unknown'
    ? rule.diagnosticCode === 'schematic.event'
    : 'conditions' in rule && rule.conditions.some(isSeasonal);

function sum(rows: readonly Amount[]): Amount[] {
  const totals = new Map<string, number>();
  for (const { itemId, amount } of rows) totals.set(itemId, (totals.get(itemId) ?? 0) + amount);
  return [...totals].map(([itemId, amount]) => ({ itemId, amount }));
}

export function gameGoals({ dataset }: Loaded): Goal[] {
  const goals: Goal[] = [];
  for (const [id, { kind, tier, costs, unresolvedCosts, prerequisites }] of Object.entries(dataset.schematics)) {
    const goalKind = goalKinds[kind];
    if (!goalKind || !(costs.length + unresolvedCosts.length) || isSeasonal(prerequisites)) continue;
    const known = unresolvedCosts.flatMap(({ classId, amount }) =>
      amount !== null && classId in COST_NAMES ? [{ itemId: classId, amount }] : [],
    );
    goals.push({
      id,
      kind: goalKind,
      tier,
      whole: false,
      costs: sum([...costs, ...known]),
      missing: unresolvedCosts.length - known.length,
    });
  }
  for (const tier of new Set(
    goals.flatMap((goal) => (goal.kind === 'milestone' && goal.tier !== null ? [goal.tier] : [])),
  )) {
    const parts = goals.filter((goal) => goal.kind === 'milestone' && goal.tier === tier && !goal.whole);
    if (parts.length < 2) continue;
    goals.push({
      id: `tier:${tier}`,
      kind: 'milestone',
      tier,
      whole: true,
      costs: sum(parts.flatMap(({ costs }) => costs)),
      missing: parts.reduce((total, { missing }) => total + missing, 0),
    });
  }
  for (const [id, { construction }] of Object.entries(dataset.buildings)) {
    if (construction.length !== 1) continue;
    const [{ outputCount, costs }] = construction;
    goals.push({
      id,
      kind: 'building',
      tier: null,
      whole: false,
      costs: sum(costs).map((cost) => ({ ...cost, amount: cost.amount / outputCount })),
      missing: 0,
    });
  }
  return goals;
}

export function goalBill(goal: Goal, copies: number, producible: ReadonlySet<string>) {
  const bill = goal.costs.map(({ itemId, amount }) => ({ itemId, count: Math.ceil(amount * copies) }));
  return {
    make: bill.filter(({ itemId }) => producible.has(itemId)),
    bring: bill.filter(({ itemId }) => !producible.has(itemId)),
  };
}
