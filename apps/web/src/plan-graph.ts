import type { Operation } from '../../../packages/solver/src/load-dataset.ts';
import type { FactoryRequest, FactoryResult } from '../../../packages/solver/src/plan-factory.ts';
import { amplifyOperation } from '../../../packages/solver/src/schedule-machines.ts';

type Plan = Extract<FactoryResult, { status: 'optimal' }>;
export type NodeKind = 'resource' | 'supply' | 'recipe' | 'target' | 'surplus' | 'power';
export type PlanNode = {
  id: string;
  kind: NodeKind;
  entityId: string;
  buildingId?: string;
  layer: number;
  row: number;
};
export type PlanFlow = { id: string; from: string; to: string; itemId: string; perMinute: number };
export const recipeNode = ({ recipeId, buildingId }: { recipeId: string; buildingId: string }) =>
  `recipe:${recipeId}/${buildingId}`;
export type PlanGraph = { nodes: readonly PlanNode[]; flows: readonly PlanFlow[]; layers: number; rows: number };

export function planGraph(plan: Plan, request: FactoryRequest, operations: readonly Operation[]): PlanGraph {
  const nodes = new Map<string, Omit<PlanNode, 'layer' | 'row'>>();
  const makers = new Map<string, { node: string; perMinute: number }[]>();
  const users = new Map<string, { node: string; perMinute: number }[]>();
  function add(
    side: typeof makers,
    kind: NodeKind,
    entityId: string,
    itemId: string,
    perMinute: number,
    buildingId?: string,
  ) {
    if (perMinute <= 0) return;
    const id = buildingId ? recipeNode({ recipeId: entityId, buildingId }) : `${kind}:${entityId}`;
    nodes.set(id, { id, kind, entityId, buildingId });
    side.set(itemId, [...(side.get(itemId) ?? []), { node: id, perMinute }]);
  }
  for (const { itemId, perMinute } of plan.resources) add(makers, 'resource', itemId, itemId, perMinute);
  for (const { itemId, usedPerMinute } of plan.supplies) add(makers, 'supply', itemId, itemId, usedPerMinute);
  for (const { recipeId, buildingId, cyclesPerMinute } of plan.operations) {
    const original = operations.find(
      (candidate) => candidate.recipeId === recipeId && candidate.buildingId === buildingId,
    )!;
    const operation = amplifyOperation(original, request.machines?.[recipeId]?.somersloops ?? 0) ?? original;
    for (const { itemId, amount } of operation.inputs)
      add(users, 'recipe', recipeId, itemId, amount * cyclesPerMinute, buildingId);
    for (const { itemId, amount } of operation.outputs)
      add(makers, 'recipe', recipeId, itemId, amount * cyclesPerMinute, buildingId);
  }
  for (const { itemId, perMinute } of request.targets) add(users, 'target', itemId, itemId, perMinute);
  for (const { itemId, perMinute } of plan.surplus) add(users, 'surplus', itemId, itemId, perMinute);
  const burned = new Map<string, number>();
  for (const source of plan.plant?.sources ?? []) {
    for (const { itemId, perMinute } of source.burns)
      burned.set(`${source.buildingId}|${itemId}`, (burned.get(`${source.buildingId}|${itemId}`) ?? 0) + perMinute);
  }
  for (const [key, perMinute] of burned) {
    const [buildingId, itemId] = key.split('|');
    add(users, 'power', buildingId, itemId, perMinute);
  }

  const flows: PlanFlow[] = [];
  for (const [itemId, from] of makers) {
    const total = from.reduce((sum, { perMinute }) => sum + perMinute, 0);
    for (const maker of from) {
      for (const user of users.get(itemId) ?? []) {
        const perMinute = (user.perMinute * maker.perMinute) / total;
        if (perMinute > 0)
          flows.push({
            id: `${maker.node}>${user.node}>${itemId}`,
            from: maker.node,
            to: user.node,
            itemId,
            perMinute,
          });
      }
    }
  }
  return { ...layout([...nodes.values()], flows), flows };
}

function layout(
  nodes: readonly Omit<PlanNode, 'layer' | 'row'>[],
  flows: readonly PlanFlow[],
): Omit<PlanGraph, 'flows'> {
  const next = new Map<string, string[]>(nodes.map(({ id }) => [id, []]));
  for (const { from, to } of flows) next.get(from)!.push(to);
  const state = new Map<string, 'open' | 'done'>();
  const forward = new Map<string, string[]>();
  const order: string[] = [];
  function visit(id: string) {
    state.set(id, 'open');
    const kept: string[] = [];
    for (const to of next.get(id)!) {
      if (state.get(to) === 'open') continue;
      if (!state.has(to)) visit(to);
      kept.push(to);
    }
    forward.set(id, kept);
    state.set(id, 'done');
    order.unshift(id);
  }
  const starts = [...nodes].sort((a, b) => Number(a.kind === 'recipe') - Number(b.kind === 'recipe'));
  for (const { id } of starts) if (!state.has(id)) visit(id);

  const layer = new Map(nodes.map(({ id }) => [id, 0]));
  for (const id of order)
    for (const to of forward.get(id)!) layer.set(to, Math.max(layer.get(to)!, layer.get(id)! + 1));
  const last = Math.max(0, ...layer.values());
  for (const { id, kind } of nodes)
    if (kind === 'target' || kind === 'surplus' || kind === 'power') layer.set(id, last);
  for (const { id, kind } of nodes) {
    const after = forward.get(id)!;
    if ((kind === 'resource' || kind === 'supply') && after.length > 0)
      layer.set(id, Math.max(layer.get(id)!, Math.min(...after.map((to) => layer.get(to)!)) - 1));
  }

  const columns: string[][] = Array.from({ length: last + 1 }, () => []);
  for (const id of order) columns[layer.get(id)!].push(id);
  const linked = new Map<string, string[]>(nodes.map(({ id }) => [id, []]));
  for (const { from, to } of flows) {
    linked.get(from)!.push(to);
    linked.get(to)!.push(from);
  }
  const position = new Map<string, number>();
  const place = (column: string[]) => column.forEach((id, index) => position.set(id, index - (column.length - 1) / 2));
  columns.forEach(place);
  const links = flows.map(({ from, to }) => [from, to] as const);
  const crossings = () => countCrossings(links, layer, position);
  let best = { count: crossings(), order: columns.map((column) => [...column]) };
  for (let pass = 0; pass < 24; pass += 1) {
    for (const column of pass % 2 ? [...columns].reverse() : columns) {
      const centre = new Map(
        column.map((id) => {
          const near = linked.get(id)!;
          return [
            id,
            near.length ? near.reduce((sum, other) => sum + position.get(other)!, 0) / near.length : position.get(id)!,
          ];
        }),
      );
      column.sort((a, b) => centre.get(a)! - centre.get(b)!);
      place(column);
    }
    for (let improved = true, guard = 0; improved && guard < 4; guard += 1) {
      improved = false;
      for (const column of columns) {
        for (let index = 0; index + 1 < column.length; index += 1) {
          const before = crossings();
          [column[index], column[index + 1]] = [column[index + 1], column[index]];
          place(column);
          if (crossings() < before) improved = true;
          else {
            [column[index], column[index + 1]] = [column[index + 1], column[index]];
            place(column);
          }
        }
      }
    }
    const count = crossings();
    if (count < best.count) best = { count, order: columns.map((column) => [...column]) };
  }
  best.order.forEach((column, index) => {
    columns[index] = column;
    place(column);
  });
  const rows = Math.max(0, ...columns.map(({ length }) => length));
  return {
    layers: columns.length,
    rows,
    nodes: nodes.map((node) => ({ ...node, layer: layer.get(node.id)!, row: position.get(node.id)! + (rows - 1) / 2 })),
  };
}

export function traceNode(flows: readonly PlanFlow[], selected: string) {
  const traced = { nodes: new Set([selected]), flows: new Set<string>() };
  for (const [near, far] of [
    ['from', 'to'],
    ['to', 'from'],
  ] as const) {
    const visited = new Set([selected]);
    for (const id of visited) {
      for (const flow of flows) {
        if (flow[near] !== id) continue;
        traced.flows.add(flow.id);
        traced.nodes.add(flow[far]);
        visited.add(flow[far]);
      }
    }
  }
  return traced;
}

function countCrossings(
  links: readonly (readonly [string, string])[],
  layer: ReadonlyMap<string, number>,
  position: ReadonlyMap<string, number>,
) {
  const lines = links
    .map(([from, to]) => {
      const [a, b] = [layer.get(from)!, layer.get(to)!];
      return a <= b ? [a, position.get(from)!, b, position.get(to)!] : [b, position.get(to)!, a, position.get(from)!];
    })
    .filter(([a, , b]) => b > a);
  const at = ([x1, y1, x2, y2]: number[], x: number) => y1 + ((y2 - y1) * (x - x1)) / (x2 - x1);
  let count = 0;
  for (let i = 0; i < lines.length; i += 1) {
    for (let j = i + 1; j < lines.length; j += 1) {
      const lo = Math.max(lines[i][0], lines[j][0]);
      const hi = Math.min(lines[i][2], lines[j][2]);
      if (hi <= lo) continue;
      if ((at(lines[i], lo + 1e-3) - at(lines[j], lo + 1e-3)) * (at(lines[i], hi - 1e-3) - at(lines[j], hi - 1e-3)) < 0)
        count += 1;
    }
  }
  return count;
}
