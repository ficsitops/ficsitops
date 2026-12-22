import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadProductionDataset } from '../../../packages/solver/src/load-dataset.ts';
import { defaultDraft, newRow, type Loaded } from './game-data.ts';
import { fromPlanFile, toPlanFile } from './saved-plan.ts';
import { fromShareHash, hasSharedPlan, toShareHash } from './share-link.ts';

const load = async (path: string | URL) =>
  (await loadProductionDataset(JSON.parse(readFileSync(path, 'utf8')))) as Loaded;
const sample = await load(new URL('./sample/dataset.json', import.meta.url));

test('a link carries the whole plan except build progress', async () => {
  const usual = defaultDraft(sample);
  const [first, ...others] = [...usual.recipeIds];
  const draft = {
    ...usual,
    name: 'Änderung 工場',
    targets: [newRow('Desc_SynthPlate_C', '37.5')],
    recipeIds: new Set(others),
    machines: { [others[0]]: { maxClockRatio: 2 } },
    clocks: 'equal' as const,
    completed: new Set<string>(),
    logistics: {
      ...usual.logistics,
      belt: 'Build_SynthBelt_C',
      resources: { Desc_SynthOre_C: { purity: 'pure' as const, clock: 1.5 } },
    },
    built: { x: 3 },
  };
  const hash = await toShareHash(sample, draft);
  assert.ok(hasSharedPlan(hash) && /^#p=[\w-]+$/.test(hash));
  const file = await fromShareHash(sample, hash);
  assert.deepEqual(file, { ...toPlanFile(sample, draft), built: {} });
  const opened = fromPlanFile(sample, file!);
  assert.ok(opened.ok && !opened.draft.recipeIds.has(first) && opened.draft.name === draft.name);
});

test('a damaged or oversized link opens nothing', async () => {
  const hash = await toShareHash(sample, { ...defaultDraft(sample), targets: [newRow('Desc_SynthPlate_C', '1')] });
  for (const bad of ['#plan=', '#plan=%%%', '#p=', '#p=%%%', hash.slice(0, -8), '#p=AAAA'])
    assert.equal(await fromShareHash(sample, bad), null, bad);
  const huge = new Blob([' '.repeat(5_000_000)]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const packed = Buffer.from(await new Response(huge).arrayBuffer()).toString('base64url');
  assert.ok(packed.length < 10_000);
  assert.equal(await fromShareHash(sample, `#plan=${packed}`), null);
  assert.equal(await fromShareHash(sample, `#p=${packed}`), null);
});

test('links made before the compact form still open', async () => {
  const old =
    '#plan=PY5JSwQxFIT_itQ5Si_Ti7nqxZOC4EVkeJ28nglmaZO0IsP8d8ks3urVq6K-A-YQHWVIzEYlk8OSbhdLHgLfHJMJHrIW0JQpcX7SkEh7arpeboa26wdNw9AVUQ2tHttuasdu01TUj_N9rwfVTk0zbrp6nOe-vm8GqqdJVbwZGQI7cvx2XUF1V91Vt-nX5z1noyDgyTEknq2-scZ_QiBT3HFOkO8HmMzuBPTISW1fS-_FUubtAwQi5VKtGxw_BNK6LNZw6X0IWONMvmgV3GI5s4b0q7UCjtTe-BI9HAXSwuV1AFl7dqbVWG387hQ4Cigb1GeCBH-tZCGwRBOiyb-QiJzCGhWnYocfjteRmVQO8R_IB30ahAu6UId5hoAzni8jpHXBKNnILnyfj-Mf';
  const file = await fromShareHash(sample, old);
  const draft = {
    ...defaultDraft(sample),
    name: 'Old link',
    targets: [newRow('Desc_SynthPlate_C', '12')],
    clocks: 'equal' as const,
  };
  assert.deepEqual(file, { ...toPlanFile(sample, draft), built: {} });
});

test('the compact form keeps unlocks, settings and names that do not follow the usual pattern', async () => {
  const usual = defaultDraft(sample);
  const tiers = Object.entries(sample.dataset.schematics).map(([id]) => id);
  const draft = {
    ...usual,
    targets: [newRow('Desc_SynthPlate_C', '5', 'For the elevator')],
    supplies: [newRow('Desc_SynthPlate_C', '1')],
    completed: new Set(tiers.slice(0, 2)),
    priority: 'power' as const,
    factories: [{ name: 'One', recipes: [...usual.recipeIds].slice(0, 1) }],
    recipeIds: new Set([...usual.recipeIds, 'Odd_Recipe_Name']),
  };
  const file = await fromShareHash(sample, await toShareHash(sample, draft));
  assert.deepEqual(file, { ...toPlanFile(sample, draft), built: {} });
});

const installed = process.env.FICSITOPS_INSTALLED_DATASET;
test('a real plan fits in a chat message', { skip: !installed }, async () => {
  const loaded = await load(installed!);
  const targets = ['Desc_SpaceElevatorPart_7_C', 'Desc_SpaceElevatorPart_9_C', 'Desc_Computer_C'].map((id) =>
    newRow(id, '5.2083333333'),
  );
  const hash = await toShareHash(loaded, { ...defaultDraft(loaded), targets });
  console.log('link length', hash.length);
  assert.ok(hash.length < 400, `${hash.length}`);
});
