import type { PlanGraph, PlanNode } from './plan-graph.ts';

export const machineGroups = {
  smelting: 'Smelting',
  making: 'Parts',
  assembly: 'Assembly',
  refining: 'Refining',
  advanced: 'Advanced',
} as const;
export type MachineGroup = keyof typeof machineGroups;
const groupOf: Record<string, MachineGroup> = {
  Build_SmelterMk1_C: 'smelting',
  Build_FoundryMk1_C: 'smelting',
  Build_ConstructorMk1_C: 'making',
  Build_AssemblerMk1_C: 'assembly',
  Build_ManufacturerMk1_C: 'assembly',
  Build_OilRefinery_C: 'refining',
  Build_Packager_C: 'refining',
  Build_Blender_C: 'refining',
  Build_HadronCollider_C: 'advanced',
  Build_Converter_C: 'advanced',
  Build_QuantumEncoder_C: 'advanced',
};
export const machineGroup = (buildingId: string): MachineGroup => groupOf[buildingId] ?? 'making';

export const stageOf = ({ layer }: PlanNode) => Math.max(1, layer);

function describe(nodes: readonly PlanNode[]) {
  const count = (...groups: MachineGroup[]) =>
    nodes.filter(({ buildingId }) => groups.includes(machineGroup(buildingId!))).length;
  const [processing, parts, assembly] = [count('smelting', 'refining'), count('making'), count('assembly', 'advanced')];
  if (assembly >= parts && assembly >= processing) return 'Assembly';
  return parts >= processing ? 'Parts' : 'Processing';
}

export function buildStages({ nodes }: PlanGraph) {
  const stages = new Map<number, PlanNode[]>();
  for (const node of nodes)
    if (node.kind === 'recipe') stages.set(stageOf(node), [...(stages.get(stageOf(node)) ?? []), node]);
  return [...stages]
    .sort(([a], [b]) => a - b)
    .map(([stage, members]) => ({
      stage,
      title: describe(members),
      nodes: members.sort((a, b) => a.row - b.row),
    }));
}

export function columnTitles(graph: PlanGraph): string[] {
  const stages = new Map(buildStages(graph).map(({ stage, title }) => [stage, title]));
  return Array.from({ length: graph.layers }, (_, layer) => {
    const kinds = new Set(graph.nodes.filter((node) => node.layer === layer).map(({ kind }) => kind));
    if (kinds.has('target')) return 'Targets';
    if ([...kinds].every((kind) => kind === 'resource' || kind === 'supply')) return 'Resources';
    return `${Math.max(1, layer)} · ${stages.get(Math.max(1, layer)) ?? 'Parts'}`;
  });
}
