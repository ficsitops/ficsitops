import type { ManufacturingDatasetV1 } from './dataset-schema.ts';
import type { LinearProgram, LinearSolver } from './linear-program.ts';
import type { DatasetDiagnostic, Operation } from './load-dataset.ts';

type Items = ManufacturingDatasetV1['items'];

export type PlanRequest = {
  targets: readonly { itemId: string; perMinute: number }[];
  recipeIds: readonly string[];
  buildingIds?: readonly string[];
  supplies?: readonly { itemId: string; maxPerMinute: number }[];
  resources: readonly { itemId: string; maxPerMinute: number | null; weight: number }[];
  operationCaps?: readonly { recipeId: string; maxOperationCyclesPerMinute: number }[];
};

export type PlanResult =
  | {
      status: 'optimal';
      operations: readonly {
        recipeId: string;
        buildingId: string;
        cyclesPerMinute: number;
        machineEquivalents: number;
      }[];
      resources: readonly { itemId: string; perMinute: number }[];
      supplies: readonly { itemId: string; usedPerMinute: number; sparePerMinute: number }[];
      surplus: readonly { itemId: string; perMinute: number; sink: Items[string]['sink']['kind'] }[];
    }
  | {
      status: 'infeasible';
      unmet: readonly { itemId: string; requestedPerMinute: number; achievablePerMinute: number }[];
    }
  | { status: 'invalid'; diagnostics: readonly DatasetDiagnostic[] }
  | { status: 'failed'; message: string };

export const TOLERANCE = 1e-6;
const ROUNDING = 1e-9;

export function usableOperations(
  operations: readonly Operation[],
  { recipeIds, buildingIds }: Pick<PlanRequest, 'recipeIds' | 'buildingIds'>,
): Operation[] {
  const recipes = new Set(recipeIds);
  const buildings = buildingIds && new Set(buildingIds);
  return operations.filter(
    ({ recipeId, buildingId }) => recipes.has(recipeId) && (!buildings || buildings.has(buildingId)),
  );
}

type Sizes = { items: ReadonlyMap<string, number>; rates: ReadonlyMap<Operation, number> };

function estimateSizes(operations: readonly Operation[], targets: PlanRequest['targets']): Sizes {
  const items = new Map<string, number>();
  const rates = new Map<Operation, number>();
  const makers = new Map<string, Operation[]>();
  for (const operation of operations)
    for (const { itemId } of operation.outputs) {
      makers.set(itemId, [...(makers.get(itemId) ?? []), operation]);
    }
  const open = new Map(targets.map(({ itemId, perMinute }) => [itemId, perMinute]));
  while (open.size) {
    const [itemId, size] = [...open].reduce((largest, entry) => (entry[1] > largest[1] ? entry : largest));
    open.delete(itemId);
    items.set(itemId, size);
    for (const operation of makers.get(itemId) ?? []) {
      if (rates.has(operation)) continue;
      const cycles = size / operation.outputs.find((output) => output.itemId === itemId)!.amount;
      rates.set(operation, cycles);
      for (const input of operation.inputs) {
        if (!items.has(input.itemId))
          open.set(input.itemId, Math.max(open.get(input.itemId) ?? 0, cycles * input.amount));
      }
    }
  }
  for (const [itemId, sources] of makers) {
    if (items.has(itemId)) continue;
    const flows = sources.flatMap((operation) => {
      const cycles = rates.get(operation);
      return cycles === undefined ? [] : cycles * operation.outputs.find((output) => output.itemId === itemId)!.amount;
    });
    if (flows.length) items.set(itemId, Math.min(...flows));
  }
  return { items, rates };
}

function check(items: Items, operations: readonly Operation[], request: PlanRequest): DatasetDiagnostic[] {
  const diagnostics: DatasetDiagnostic[] = [];
  const report = (code: string, path: string, message: string) => diagnostics.push({ code, path, message });
  const valid = (value: number) => Number.isFinite(value) && value >= 0;
  function unique(ids: readonly string[], path: string) {
    ids.forEach((id, index) => {
      if (ids.indexOf(id) !== index) report('plan.duplicate', `${path}[${index}]`, `Repeated ${id}`);
    });
  }
  function checkItems(rows: readonly { itemId: string }[], path: string) {
    unique(
      rows.map((row) => row.itemId),
      path,
    );
    rows.forEach(({ itemId }, index) => {
      if (!Object.hasOwn(items, itemId)) report('plan.item', `${path}[${index}].itemId`, `Unknown item ${itemId}`);
    });
  }
  checkItems(request.targets, 'targets');
  request.targets.forEach(({ perMinute }, index) => {
    if (!valid(perMinute)) report('plan.rate', `targets[${index}].perMinute`, 'Expected a rate of zero or more');
  });
  checkItems(request.supplies ?? [], 'supplies');
  request.supplies?.forEach(({ maxPerMinute }, index) => {
    if (!valid(maxPerMinute)) report('plan.rate', `supplies[${index}].maxPerMinute`, 'Expected a rate of zero or more');
  });
  checkItems(request.resources, 'resources');
  request.resources.forEach(({ maxPerMinute, weight }, index) => {
    if (maxPerMinute !== null && !valid(maxPerMinute)) {
      report('plan.rate', `resources[${index}].maxPerMinute`, 'Expected a rate of zero or more, or null');
    }
    if (!valid(weight)) report('plan.weight', `resources[${index}].weight`, 'Expected a weight of zero or more');
  });
  const known = new Set(operations.map((operation) => operation.recipeId));
  unique(request.recipeIds, 'recipeIds');
  request.recipeIds.forEach((id, index) => {
    if (!known.has(id)) report('plan.recipe', `recipeIds[${index}]`, `Unknown recipe ${id}`);
  });
  const caps = request.operationCaps ?? [];
  unique(
    caps.map((cap) => cap.recipeId),
    'operationCaps',
  );
  caps.forEach(({ recipeId, maxOperationCyclesPerMinute }, index) => {
    if (!known.has(recipeId)) report('plan.recipe', `operationCaps[${index}].recipeId`, `Unknown recipe ${recipeId}`);
    if (!valid(maxOperationCyclesPerMinute)) {
      report('plan.rate', `operationCaps[${index}].maxOperationCyclesPerMinute`, 'Expected a rate of zero or more');
    }
  });
  const buildings = new Set(operations.map((operation) => operation.buildingId));
  unique(request.buildingIds ?? [], 'buildingIds');
  request.buildingIds?.forEach((id, index) => {
    if (!buildings.has(id)) report('plan.building', `buildingIds[${index}]`, `No recipe runs on ${id}`);
  });
  const capped = new Set(caps.map((cap) => cap.recipeId));
  for (const { recipeId, requiresCapacityBound } of usableOperations(operations, request)) {
    if (requiresCapacityBound && !capped.has(recipeId)) {
      report('operation.capacityRequired', 'operationCaps', `${recipeId} has no inputs and needs a cycle limit`);
    }
  }
  return diagnostics;
}

export type OperationCost = (operation: Operation) => number;

export function solvePlan(
  { items }: Pick<ManufacturingDatasetV1, 'items'>,
  allOperations: readonly Operation[],
  request: PlanRequest,
  solve: LinearSolver,
  cost?: OperationCost,
): PlanResult {
  const diagnostics = check(items, allOperations, request);
  if (diagnostics.length) return { status: 'invalid', diagnostics };
  const first = solveScaled(items, allOperations, request, solve, cost);
  return first.sizes ? solveScaled(items, allOperations, request, solve, cost, first.sizes).result : first.result;
}

function solveScaled(
  items: Items,
  allOperations: readonly Operation[],
  request: PlanRequest,
  solve: LinearSolver,
  cost?: OperationCost,
  known?: Sizes,
): { result: PlanResult; sizes?: Sizes } {
  const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const byItem = (a: { itemId: string }, b: { itemId: string }) => order(a.itemId, b.itemId);
  const enabled = new Set(request.recipeIds);
  const operations = usableOperations(allOperations, request).sort(
    (a, b) => order(a.recipeId, b.recipeId) || order(a.buildingId, b.buildingId),
  );
  const targets = request.targets.filter((target) => target.perMinute > 0).sort(byItem);
  const supplies = [...(request.supplies ?? [])].sort(byItem);
  const resources = [...request.resources].sort(byItem);
  const caps = new Map(request.operationCaps?.map((cap) => [cap.recipeId, cap.maxOperationCyclesPerMinute]));

  const scale = Math.max(0, ...targets.map((target) => target.perMinute)) || 1;
  const itemIds = [
    ...new Set([
      ...operations.flatMap((operation) => [...operation.inputs, ...operation.outputs].map((amount) => amount.itemId)),
      ...[...targets, ...supplies, ...resources].map((row) => row.itemId),
    ]),
  ].sort(order);
  const sizes = known ?? estimateSizes(operations, targets);
  const itemSize = itemIds.map((id) => sizes.items.get(id) ?? scale);
  const rowOf = new Map(itemIds.map((id, index) => [id, index]));
  const wanted = new Map(targets.map((target) => [target.itemId, target.perMinute]));

  type Column = LinearProgram['columns'][number];
  const net = operations.map((operation) => {
    const terms = new Map<number, number>();
    const add = (itemId: string, amount: number) => {
      const row = rowOf.get(itemId)!;
      terms.set(row, (terms.get(row) ?? 0) + amount);
    };
    operation.outputs.forEach(({ itemId, amount }) => add(itemId, amount));
    operation.inputs.forEach(({ itemId, amount }) => add(itemId, -amount));
    return [...terms];
  });
  const draw = (itemId: string, max: number | null): Column => ({
    max: max === null ? null : max / itemSize[rowOf.get(itemId)!],
    terms: [[rowOf.get(itemId)!, 1]],
  });
  const cappedRecipes = [...caps.keys()].filter((id) => enabled.has(id)).sort(order);
  const capRow = new Map(cappedRecipes.map((id, index) => [id, itemIds.length + index]));
  const columnSize = [
    ...operations.map((operation) => sizes.rates.get(operation) ?? scale),
    ...[...supplies, ...resources].map(({ itemId }) => itemSize[rowOf.get(itemId)!]),
  ];
  const columns: Column[] = [
    ...operations.map(({ recipeId }, index): Column => {
      const row = capRow.get(recipeId);
      const terms = net[index].map(([item, amount]) => [item, (amount * columnSize[index]) / itemSize[item]] as const);
      return {
        max: null,
        terms: row === undefined ? terms : [...terms, [row, columnSize[index] / (caps.get(recipeId) || 1)]],
      };
    }),
    ...supplies.map((supply) => draw(supply.itemId, supply.maxPerMinute)),
    ...resources.map((resource) => draw(resource.itemId, resource.maxPerMinute)),
  ];
  const rows: LinearProgram['rows'][number][] = [
    ...itemIds.map((id, row) => ({ min: (wanted.get(id) ?? 0) / itemSize[row], max: null })),
    ...cappedRecipes.map((id) => ({ min: null, max: caps.get(id)! > 0 ? 1 : 0 })),
  ];

  const shortfall = targets.map((target) => draw(target.itemId, target.perMinute));
  const elastic = solve({ columns: [...columns, ...shortfall], rows }, [
    ...columns.map(() => 0),
    ...targets.map(({ itemId, perMinute }) => itemSize[rowOf.get(itemId)!] / perMinute),
  ]);
  if (!('values' in elastic))
    return { result: { status: 'failed', message: `Feasibility check ended as ${elastic.status}` } };
  const unmet = targets.flatMap(({ itemId, perMinute }, index) => {
    const missing = elastic.values[columns.length + index] * itemSize[rowOf.get(itemId)!];
    return missing <= TOLERANCE * perMinute
      ? []
      : [
          {
            itemId,
            requestedPerMinute: perMinute,
            achievablePerMinute: Math.max(0, perMinute - missing),
          },
        ];
  });
  if (unmet.length) return { result: { status: 'infeasible', unmet } };

  const resourceStart = operations.length + supplies.length;
  const goals = [
    ...(cost
      ? [columns.map((_, index) => (index < operations.length ? cost(operations[index]) * columnSize[index] : 0))]
      : []),
    columns.map((_, index) =>
      index < resourceStart ? 0 : resources[index - resourceStart].weight * columnSize[index],
    ),
    columns.map(({ terms }) =>
      terms.reduce((sum, [row, amount]) => (row < itemIds.length ? sum + amount * itemSize[row] : sum), 0),
    ),
    ...(resources.some(({ weight }) => weight === 0)
      ? [
          columns.map((_, index) =>
            index >= resourceStart && resources[index - resourceStart].weight === 0 ? columnSize[index] : 0,
          ),
        ]
      : []),
    columns.map((_, index) =>
      index < operations.length ? columnSize[index] / operations[index].baseCyclesPerMinute : 0,
    ),
  ].map((goal) => goal.map((value) => value / scale));
  const reached: number[] = [];
  let values: readonly number[] = [];
  for (const [stage, goal] of goals.entries()) {
    const attempt = (slack: number) =>
      solve(
        {
          columns: columns.map((column, index) => ({
            ...column,
            terms: [...column.terms, ...reached.map((_, held) => [rows.length + held, goals[held][index]] as const)],
          })),
          rows: [...rows, ...reached.map((best) => ({ min: null, max: best + slack * Math.max(1, Math.abs(best)) }))],
        },
        goal,
      );
    let solution = attempt(0);
    if (!('values' in solution) && stage > 0) solution = attempt(1e-8);
    if (!('values' in solution))
      return { result: { status: 'failed', message: `Goal ${stage + 1} ended as ${solution.status}` } };
    values = solution.values;
    reached.push(solution.objective);
  }

  const flows = values.map((value) => (value <= ROUNDING ? 0 : value));
  const balance = itemIds.map((id) => -(wanted.get(id) ?? 0));
  const traffic = itemIds.map((id) => wanted.get(id) ?? 0);
  columns.forEach(({ terms }, index) => {
    for (const [row, amount] of terms)
      if (row < itemIds.length) {
        balance[row] += amount * flows[index] * itemSize[row];
        traffic[row] += Math.abs(amount * flows[index] * itemSize[row]);
      }
  });
  const allowance = traffic.map((total, row) => TOLERANCE * total + ROUNDING * itemSize[row]);
  const broken = balance.findIndex(
    (value, row) => value < -(wanted.has(itemIds[row]) ? TOLERANCE * traffic[row] : allowance[row]),
  );
  const rates = flows.map((value, index) => value * columnSize[index]);
  const flowOf = (itemId: string) => traffic[rowOf.get(itemId)!] || itemSize[rowOf.get(itemId)!];
  if (broken >= 0)
    return {
      result: { status: 'failed', message: `${itemIds[broken]} is short by ${-balance[broken]} per minute` },
      sizes: {
        items: new Map(itemIds.map((id) => [id, flowOf(id)])),
        rates: new Map(
          operations.map((operation, index) => [
            operation,
            rates[index] || Math.min(...operation.outputs.map(({ itemId, amount }) => flowOf(itemId) / amount)),
          ]),
        ),
      },
    };
  const matters = (index: number) =>
    columns[index].terms.some(
      ([row, amount]) =>
        row < itemIds.length && Math.abs(amount * flows[index] * itemSize[row]) > TOLERANCE * traffic[row],
    );
  const result: PlanResult = {
    status: 'optimal',
    operations: operations.flatMap(({ recipeId, buildingId, baseCyclesPerMinute }, index) =>
      matters(index)
        ? [
            {
              recipeId,
              buildingId,
              cyclesPerMinute: rates[index],
              machineEquivalents: rates[index] / baseCyclesPerMinute,
            },
          ]
        : [],
    ),
    resources: resources.flatMap(({ itemId }, index) =>
      rates[resourceStart + index] ? [{ itemId, perMinute: rates[resourceStart + index] }] : [],
    ),
    supplies: supplies.map(({ itemId, maxPerMinute }, index) => {
      const used = Math.min(maxPerMinute, rates[operations.length + index]);
      return { itemId, usedPerMinute: used, sparePerMinute: maxPerMinute - used };
    }),
    surplus: itemIds.flatMap((itemId, row) =>
      balance[row] > ROUNDING * (traffic[row] + itemSize[row])
        ? [{ itemId, perMinute: balance[row], sink: items[itemId].sink.kind }]
        : [],
    ),
  };
  return { result };
}
