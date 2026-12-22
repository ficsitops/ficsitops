import type { PlanFlow, PlanGraph } from './plan-graph.ts';

export type GroupFlow = { itemId: string; perMinute: number };
export type FactoryGroup = {
  id: string;
  itemId: string;
  nodes: string[];
  machines: number;
  name?: string;
  imports: GroupFlow[];
  exports: GroupFlow[];
};

export const ONE_FACTORY = 30;

export function suggestFactories(
  graph: PlanGraph,
  machinesOf: ReadonlyMap<string, number>,
  isSolid: (itemId: string) => boolean,
): FactoryGroup[] {
  const kindOf = new Map(graph.nodes.map((node) => [node.id, node.kind]));
  const recipes = graph.nodes.filter(({ kind }) => kind === 'recipe').map(({ id }) => id);
  const total = recipes.reduce((sum, id) => sum + (machinesOf.get(id) ?? 0), 0);
  if (recipes.length === 0) return [];
  const parent = new Map(recipes.map((id) => [id, id]));
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root)!;
    parent.set(id, root);
    return root;
  };
  const join = (a: string, b: string) => {
    const [x, y] = [find(a), find(b)];
    if (x !== y) parent.set(y, x);
  };
  const between = graph.flows.filter(({ from, to }) => kindOf.get(from) === 'recipe' && kindOf.get(to) === 'recipe');

  if (total >= ONE_FACTORY) {
    const users = new Map<string, Set<string>>();
    for (const { from, to, itemId } of graph.flows) {
      if (kindOf.get(from) !== 'recipe') continue;
      users.set(itemId, (users.get(itemId) ?? new Set()).add(to));
    }
    const cut = (itemId: string) => isSolid(itemId) && (users.get(itemId)?.size ?? 0) > 1;
    const largest = Math.max(40, total / 4);
    const sizeOf = () => {
      const size = new Map<string, number>();
      for (const id of recipes) size.set(find(id), (size.get(find(id)) ?? 0) + (machinesOf.get(id) ?? 0));
      return size;
    };
    for (const { from, to, itemId } of between) if (!isSolid(itemId)) join(from, to);
    for (const { from, to, itemId } of [...between]
      .filter(({ itemId }) => isSolid(itemId) && !cut(itemId))
      .sort((a, b) => b.perMinute - a.perMinute)) {
      const size = sizeOf();
      if (find(from) !== find(to) && size.get(find(from))! + size.get(find(to))! <= largest) join(from, to);
      void itemId;
    }

    const smallest = Math.max(12, total * 0.08);
    for (;;) {
      const size = sizeOf();
      if (size.size === 1) break;
      const kinds = new Map<string, number>();
      for (const id of recipes) kinds.set(find(id), (kinds.get(find(id)) ?? 0) + 1);
      const [small] = [...size]
        .filter(([root, machines]) => machines < smallest || kinds.get(root) === 1)
        .sort((a, b) => a[1] - b[1]);
      if (!small) break;
      const trade = new Map<string, number>();
      for (const { from, to, perMinute } of between) {
        const [a, b] = [find(from), find(to)];
        if (a === b) continue;
        if (a === small[0]) trade.set(b, (trade.get(b) ?? 0) + perMinute);
        if (b === small[0]) trade.set(a, (trade.get(a) ?? 0) + perMinute);
      }
      const [partner] = [...trade].sort(
        (a, b) =>
          Number(size.get(a[0])! + small[1] > largest) - Number(size.get(b[0])! + small[1] > largest) || b[1] - a[1],
      );
      if (!partner) break;
      join(partner[0], small[0]);
    }
  } else {
    for (const id of recipes) join(recipes[0], id);
  }

  return collect(graph, machinesOf, new Map(recipes.map((id) => [id, find(id)])));
}

export type KeptFactory = { name: string; recipes: readonly string[] };

export function keptFactories(
  graph: PlanGraph,
  machinesOf: ReadonlyMap<string, number>,
  kept: readonly KeptFactory[],
): FactoryGroup[] {
  const recipes = graph.nodes.filter(({ kind }) => kind === 'recipe');
  const home = new Map(kept.flatMap(({ recipes: ids }, index) => ids.map((id) => [id, `kept:${index}`])));
  const assignment = new Map(
    recipes.flatMap((node) => (home.has(node.entityId) ? [[node.id, home.get(node.entityId)!] as const] : [])),
  );
  const loose = recipes.filter(({ id }) => !assignment.has(id));
  for (let placed = true; placed && loose.length;) {
    placed = false;
    for (const node of [...loose]) {
      const trade = new Map<string, number>();
      for (const { from, to, perMinute } of graph.flows) {
        const other = from === node.id ? to : to === node.id ? from : null;
        const group = other && assignment.get(other);
        if (group) trade.set(group, (trade.get(group) ?? 0) + perMinute);
      }
      const [best] = [...trade].sort((a, b) => b[1] - a[1]);
      if (!best) continue;
      assignment.set(node.id, best[0]);
      loose.splice(loose.indexOf(node), 1);
      placed = true;
    }
  }
  for (const node of loose) assignment.set(node.id, 'kept:other');
  const names = new Map(kept.map(({ name }, index) => [`kept:${index}`, name]));
  const order = new Map(kept.map((_, index) => [`kept:${index}`, index]));
  return collect(graph, machinesOf, assignment)
    .map((group) => ({ ...group, name: names.get(group.id) ?? 'Everything else' }))
    .sort((a, b) => (order.get(a.id) ?? kept.length) - (order.get(b.id) ?? kept.length));
}

function collect(
  graph: PlanGraph,
  machinesOf: ReadonlyMap<string, number>,
  assignment: ReadonlyMap<string, string>,
): FactoryGroup[] {
  const kindOf = new Map(graph.nodes.map((node) => [node.id, node.kind]));
  const owner = new Map<string, string>(assignment);
  const weight = new Map<string, Map<string, number>>();
  for (const { from, to, perMinute } of graph.flows) {
    const [other, recipe] = kindOf.get(from) === 'recipe' ? [to, from] : [from, to];
    if (kindOf.get(other) === 'recipe' || kindOf.get(recipe) !== 'recipe') continue;
    const counts = weight.get(other) ?? new Map<string, number>();
    counts.set(owner.get(recipe)!, (counts.get(owner.get(recipe)!) ?? 0) + perMinute);
    weight.set(other, counts);
  }
  for (const [node, counts] of weight) owner.set(node, [...counts].sort((a, b) => b[1] - a[1])[0][0]);

  const groups = new Map<string, FactoryGroup>();
  for (const node of graph.nodes) {
    const root = owner.get(node.id);
    if (!root) continue;
    const group = groups.get(root) ?? { id: root, itemId: '', nodes: [], machines: 0, imports: [], exports: [] };
    group.nodes.push(node.id);
    group.machines += machinesOf.get(node.id) ?? 0;
    groups.set(root, group);
  }
  const add = (list: GroupFlow[], { itemId, perMinute }: PlanFlow) => {
    const known = list.find((flow) => flow.itemId === itemId);
    if (known) known.perMinute += perMinute;
    else list.push({ itemId, perMinute });
  };
  const made = new Map<string, GroupFlow[]>();
  const layerOf = new Map(graph.nodes.map((node) => [node.id, node.layer]));
  const stage = new Map<string, number>();
  for (const flow of graph.flows) {
    const [a, b] = [owner.get(flow.from), owner.get(flow.to)];
    if (a === undefined || b === undefined) continue;
    const inner = kindOf.get(flow.from) !== 'recipe' || kindOf.get(flow.to) !== 'recipe';
    if (kindOf.get(flow.from) === 'resource' || kindOf.get(flow.from) === 'supply') add(groups.get(b)!.imports, flow);
    if (kindOf.get(flow.to) === 'target' || kindOf.get(flow.to) === 'surplus')
      add(made.get(a) ?? (made.set(a, []), made.get(a)!), flow);
    if (inner || a === b) continue;
    add(groups.get(a)!.exports, flow);
    stage.set(`${a}/${flow.itemId}`, Math.max(stage.get(`${a}/${flow.itemId}`) ?? 0, layerOf.get(flow.from) ?? 0));
    add(groups.get(b)!.imports, flow);
  }
  for (const group of groups.values()) {
    for (const list of [group.imports, group.exports]) list.sort((x, y) => y.perMinute - x.perMinute);
    group.exports = [
      ...(made.get(group.id) ?? []),
      ...group.exports.filter(({ itemId }) => !made.get(group.id)?.some((flow) => flow.itemId === itemId)),
    ];
    const finished = [...group.exports].sort(
      (x, y) =>
        (stage.get(`${group.id}/${y.itemId}`) ?? 0) - (stage.get(`${group.id}/${x.itemId}`) ?? 0) ||
        y.perMinute - x.perMinute,
    );
    group.itemId = (made.get(group.id)?.[0] ?? finished[0])?.itemId ?? '';
  }
  return [...groups.values()].sort((a, b) => b.machines - a.machines);
}

export function floorColumns(
  factories: readonly Pick<FactoryGroup, 'id'>[],
  links: readonly { from: string; to: string }[],
) {
  const depth = new Map(factories.map(({ id }) => [id, 0]));
  for (let pass = 0; pass < factories.length; pass++) {
    let changed = false;
    for (const { from, to } of links) {
      const next = (depth.get(from) ?? 0) + 1;
      if (from !== to && next > (depth.get(to) ?? 0) && next < factories.length) {
        depth.set(to, next);
        changed = true;
      }
    }
    if (!changed) break;
  }
  const columns: string[][] = [];
  for (const { id } of factories) (columns[depth.get(id) ?? 0] ??= []).push(id);
  return columns.filter(Boolean);
}
