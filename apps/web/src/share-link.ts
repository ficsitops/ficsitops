import { z } from 'zod';
import { plannableRecipes, type Loaded, type PlanDraft } from './game-data.ts';
import { planFileSchema, toPlanFile, type PlanFile } from './saved-plan.ts';

const sharedSchema = planFileSchema.omit({ recipeIds: true, built: true }).extend({
  added: z.array(z.string()),
  removed: z.array(z.string()),
});
const prefix = '#plan=';
const compactPrefix = '#p=';
const MAX_BYTES = 1_000_000;

const usualRecipes = (loaded: Loaded) =>
  plannableRecipes(loaded)
    .filter(({ content, variant }) => content === 'base' && variant === 'standard')
    .map(({ recipeId }) => recipeId);

async function pipe(bytes: Uint8Array<ArrayBuffer>, through: CompressionStream | DecompressionStream) {
  const reader = new Blob([bytes]).stream().pipeThrough(through).getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    size += next.value.length;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw new Error('too large');
    }
    parts.push(next.value as Uint8Array<ArrayBuffer>);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

export const hasSharedPlan = (hash: string) => hash.startsWith(prefix) || hash.startsWith(compactPrefix);

export async function fromShareHash(loaded: Loaded, hash: string): Promise<PlanFile | null> {
  if (hash.startsWith(compactPrefix)) return fromCompact(loaded, hash);
  try {
    const text = atob(hash.slice(prefix.length).replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = await pipe(
      Uint8Array.from(text, (letter) => letter.charCodeAt(0)),
      new DecompressionStream('deflate-raw'),
    );
    const { added, removed, ...rest } = sharedSchema.parse(JSON.parse(new TextDecoder().decode(bytes)));
    const recipes = new Set([...usualRecipes(loaded), ...added]);
    for (const id of removed) recipes.delete(id);
    return { ...rest, recipeIds: [...recipes].sort(), built: {} };
  } catch {
    return null;
  }
}

const compactSchema = z.strictObject({
  d: z.string().max(80),
  v: z.string().max(40),
  n: z.string().max(100).optional(),
  t: z.array(z.tuple([z.string(), z.string()]).rest(z.string())).optional(),
  s: z.array(z.tuple([z.string(), z.string()]).rest(z.string())).optional(),
  l: z.array(z.tuple([z.string(), z.string()]).rest(z.string())).optional(),
  u: z.tuple([z.int().min(-1).max(99), z.array(z.string()), z.array(z.string())]).optional(),
  a: z.array(z.string()).optional(),
  r: z.array(z.string()).optional(),
  o: z.record(z.string(), z.unknown()).optional(),
});
type Compact = z.infer<typeof compactSchema>;

const shorten = (kind: string) => (id: string) =>
  id.startsWith(kind) && id.endsWith('_C') && id.length > kind.length + 2 ? id.slice(kind.length, -2) : `~${id}`;
const lengthen = (kind: string) => (id: string) => (id.startsWith('~') ? id.slice(1) : `${kind}${id}_C`);
const item = [shorten('Desc_'), lengthen('Desc_')] as const;
const recipe = [shorten('Recipe_'), lengthen('Recipe_')] as const;
const schematic = [shorten('Schematic_'), lengthen('Schematic_')] as const;

const usualCompact = (loaded: Loaded) =>
  new Set(
    plannableRecipes(loaded)
      .filter(({ content, variant }) => content === 'base' && variant === 'standard')
      .filter(({ outputs }) => !outputs.every(({ itemId }) => loaded.dataset.items[itemId].resource))
      .map(({ recipeId }) => recipeId),
  );
const throughTier = ({ dataset }: Loaded, tier: number) =>
  new Set(
    Object.entries(dataset.schematics)
      .filter(([, { kind, tier: at }]) => (kind === 'milestone' || kind === 'tutorial') && (at ?? 0) <= tier)
      .map(([id]) => id),
  );

type Row = { itemId: string; rate: string; why?: string };
const packRows = (rows: readonly Row[]) =>
  rows
    .filter(({ itemId }) => itemId)
    .map(({ itemId, rate, why }) => (why ? [item[0](itemId), rate, why] : [item[0](itemId), rate])) as [
    string,
    string,
    ...string[],
  ][];
const unpackRows = (rows: Compact['t']) =>
  (rows ?? []).map(([itemId, rate, why]) => ({ itemId: item[1](itemId), rate, ...(why && { why }) }));
const defaults = planFileSchema.parse({
  format: 'ficsitops-plan',
  version: 1,
  datasetId: '',
  gameVersion: '',
  targets: [],
  supplies: [],
  limits: [],
  recipeIds: [],
  machines: {},
});
const settings = [
  'machines',
  'speed',
  'clocks',
  'priority',
  'power',
  'factories',
  'logistics',
  'nodes',
  'gameMode',
] as const;

export async function toShareHash(loaded: Loaded, draft: PlanDraft): Promise<string> {
  const file = toPlanFile(loaded, draft);
  const usual = usualCompact(loaded);
  const compact: Compact = { d: file.datasetId.replace(/^sha256:/, '').slice(0, 16), v: file.gameVersion };
  if (file.name) compact.n = file.name;
  for (const [key, rows] of [
    ['t', file.targets],
    ['s', file.supplies],
    ['l', file.limits],
  ] as const)
    if (packRows(rows).length) compact[key] = packRows(rows);
  if (file.completed) {
    const has = new Set(file.completed);
    let best: Compact['u'] | null = null;
    for (let tier = -1; tier <= 9; tier++) {
      const base = throughTier(loaded, tier);
      const pair: Compact['u'] = [
        tier,
        [...has].filter((id) => !base.has(id)).map(schematic[0]),
        [...base]
          .filter((id) => !has.has(id))
          .sort()
          .map(schematic[0]),
      ];
      if (!best || pair[1].length + pair[2].length < best[1].length + best[2].length) best = pair;
    }
    compact.u = best!;
  }
  const added = file.recipeIds.filter((id) => !usual.has(id)).map(recipe[0]);
  const removed = [...usual]
    .filter((id) => !draft.recipeIds.has(id))
    .sort()
    .map(recipe[0]);
  if (added.length) compact.a = added;
  if (removed.length) compact.r = removed;
  const other = Object.fromEntries(
    settings
      .filter((key) => JSON.stringify(file[key]) !== JSON.stringify(defaults[key]))
      .map((key) => [key, file[key]]),
  );
  if (Object.keys(other).length) compact.o = other;
  const packed = await pipe(new TextEncoder().encode(JSON.stringify(compact)), new CompressionStream('deflate-raw'));
  return compactPrefix + base64url(packed);
}

const base64url = (bytes: Uint8Array) =>
  btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');

async function fromCompact(loaded: Loaded, hash: string): Promise<PlanFile | null> {
  try {
    const text = atob(hash.slice(compactPrefix.length).replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = await pipe(
      Uint8Array.from(text, (letter) => letter.charCodeAt(0)),
      new DecompressionStream('deflate-raw'),
    );
    const compact = compactSchema.parse(JSON.parse(new TextDecoder().decode(bytes)));
    const id = loaded.dataset.datasetId;
    const recipes = usualCompact(loaded);
    for (const added of compact.a ?? []) recipes.add(recipe[1](added));
    for (const removed of compact.r ?? []) recipes.delete(recipe[1](removed));
    let completed: string[] | null = null;
    if (compact.u) {
      const [tier, plus, minus] = compact.u;
      const has = throughTier(loaded, tier);
      for (const extra of plus) has.add(schematic[1](extra));
      for (const missing of minus) has.delete(schematic[1](missing));
      completed = [...has].sort();
    }
    return planFileSchema.parse({
      machines: {},
      ...compact.o,
      format: 'ficsitops-plan',
      version: 1,
      datasetId: id.replace(/^sha256:/, '').startsWith(compact.d) ? id : `sha256:${compact.d}`,
      gameVersion: compact.v,
      ...(compact.n && { name: compact.n }),
      targets: unpackRows(compact.t),
      supplies: unpackRows(compact.s),
      limits: unpackRows(compact.l),
      recipeIds: [...recipes].sort(),
      built: {},
      completed,
    });
  } catch {
    return null;
  }
}
