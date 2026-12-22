export const machineKeys = {
  Build_SmelterMk1_C: 'smelter',
  Build_FoundryMk1_C: 'foundry',
  Build_ConstructorMk1_C: 'constructor',
  Build_AssemblerMk1_C: 'assembler',
  Build_ManufacturerMk1_C: 'manufacturer',
  Build_OilRefinery_C: 'refinery',
  Build_Packager_C: 'packager',
  Build_Blender_C: 'blender',
  Build_HadronCollider_C: 'accelerator',
  Build_Converter_C: 'converter',
  Build_QuantumEncoder_C: 'encoder',
} as const;
export type MachineKey = (typeof machineKeys)[keyof typeof machineKeys] | 'other';
export const machineKey = (buildingId: string): MachineKey =>
  machineKeys[buildingId as keyof typeof machineKeys] ?? 'other';
const order = Object.keys(machineKeys);
const rank = (buildingId: string) => (order.includes(buildingId) ? order.indexOf(buildingId) : order.length);

export function byMachine<Row extends { buildingId: string; machines: number }>(
  rows: readonly Row[],
  exact: (row: Row) => number,
) {
  const groups = new Map<string, Row[]>();
  for (const row of rows) groups.set(row.buildingId, [...(groups.get(row.buildingId) ?? []), row]);
  return [...groups]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([buildingId, members]) => ({
      buildingId,
      rows: members.sort((a, b) => b.machines - a.machines),
      machines: members.reduce((sum, row) => sum + row.machines, 0),
      exact: members.reduce((sum, row) => sum + exact(row), 0),
    }));
}
