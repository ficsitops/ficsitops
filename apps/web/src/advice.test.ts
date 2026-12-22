import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import loadHighs from 'highs';
import { highsSolver } from '../../../packages/solver/src/linear-program.ts';
import { loadProductionDataset } from '../../../packages/solver/src/load-dataset.ts';
import { planFactory } from '../../../packages/solver/src/plan-factory.ts';
import { speedChoices, type Plan } from './advice.ts';
import { defaultDraft, draftRequest, newRow, type Loaded, type PlanDraft } from './game-data.ts';

const solve = highsSolver(await loadHighs());
const installed = process.env.FICSITOPS_INSTALLED_DATASET;

test('compares more machines, overclocking and Somersloops for the same output', { skip: !installed }, async () => {
  const loaded = (await loadProductionDataset(JSON.parse(readFileSync(installed!, 'utf8')))) as Loaded;
  const choicesFor = (priority: PlanDraft['priority'], allowed = { overclock: true, amplification: true }) => {
    const draft = { ...defaultDraft(loaded), priority, targets: [newRow('Desc_IronPlate_C', '60')] };
    const { request } = draftRequest(loaded, draft);
    assert.ok(request);
    const plan = planFactory(loaded, request, solve);
    assert.equal(plan.status, 'optimal');
    return speedChoices(loaded, request, plan as Plan, allowed).find(
      ({ recipeId }) => recipeId === 'Recipe_IronPlate_C',
    )!;
  };
  const plates = choicesFor('resources');
  assert.deepEqual([plates.plain.machines, plates.plain.mw, plates.plain.raw], [3, 12, 90]);
  assert.equal(plates.overclocked!.machines, 2);
  assert.ok(Math.abs(plates.overclocked!.mw! - (4 * 2.5 ** 1.321929 + 4 * 0.5 ** 1.321929)) < 1e-6);
  assert.deepEqual([plates.amplified!.machines, plates.amplified!.somersloops, plates.amplified!.raw], [2, 2, 45]);
  assert.ok(Math.abs(plates.amplified!.mw! - (16 + 16 * 0.5 ** 1.321929)) < 1e-6);
  assert.deepEqual(
    [
      plates.underslooped!.machines,
      plates.underslooped!.somersloops,
      plates.underslooped!.shards,
      plates.underslooped!.raw,
    ],
    [3, 3, 0, 45],
  );
  assert.ok(Math.abs(plates.underslooped!.mw! - 3 * 16 * 0.5 ** 1.321929) < 1e-6);
  assert.equal(plates.suggest, 'amplified');
  assert.equal(choicesFor('power').suggest, null);
  assert.equal(choicesFor('machines').suggest, 'overclocked');
  const locked = choicesFor('resources', { overclock: false, amplification: false });
  assert.deepEqual(
    [locked.overclocked, locked.amplified, locked.underslooped, locked.suggest],
    [null, null, null, null],
  );
});
