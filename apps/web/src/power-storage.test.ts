import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import loadHighs from 'highs';
import { highsSolver } from '../../../packages/solver/src/linear-program.ts';
import { loadProductionDataset } from '../../../packages/solver/src/load-dataset.ts';
import { planFactory } from '../../../packages/solver/src/plan-factory.ts';
import { defaultDraft, draftRequest, newRow, type Loaded } from './game-data.ts';
import { storageAdvice } from './power-storage.ts';

const solve = highsSolver(await loadHighs());
const installed = process.env.FICSITOPS_INSTALLED_DATASET;
const sample = (await loadProductionDataset(
  JSON.parse(readFileSync(new URL('./sample/dataset.json', import.meta.url), 'utf8')),
)) as Loaded;

function planFor(loaded: Loaded, itemId: string, rate: string, power: { buildingId: string; fuelItemId: string }) {
  const { request } = draftRequest(loaded, { ...defaultDraft(loaded), targets: [newRow(itemId, rate)], power });
  assert.ok(request);
  const plan = planFactory(loaded, request, solve);
  assert.ok(plan.status === 'optimal' && plan.plant, JSON.stringify(plan));
  return plan;
}

test(
  'builds for the average with Power Storage covering the swings of Particle Accelerators',
  { skip: !installed },
  async () => {
    const loaded = (await loadProductionDataset(JSON.parse(readFileSync(installed!, 'utf8')))) as Loaded;
    const plan = planFor(loaded, 'Desc_Diamond_C', '30', {
      buildingId: 'Build_GeneratorCoal_C',
      fuelItemId: 'Desc_Coal_C',
    });
    const advice = storageAdvice(loaded, plan);
    assert.ok(advice);
    const swings = plan.machines.filter(
      ({ power }) => power && power.averageMw !== null && power.maxMw > power.averageMw,
    );
    assert.deepEqual(
      swings.map(({ buildingId }) => buildingId),
      ['Build_HadronCollider_C'],
    );
    const [collider] = swings;
    assert.ok(Math.abs(advice.swingMw - (collider.power!.maxMw - collider.power!.averageMw!)) < 1e-9);
    assert.ok(Math.abs(advice.averageMw - (plan.plant!.peakMw - advice.swingMw)) < 1e-9);
    assert.equal(advice.generatorsForAverage, Math.ceil(advice.averageMw / 75 - 1e-9));
    assert.ok(advice.generatorsForAverage < advice.generatorsForPeak);
    assert.ok(advice.swingMwh < 100);
    assert.equal(advice.storages, Math.ceil(advice.swingMw / 100 - 1e-9));
  },
);

test('gives no advice when every machine draws the same all the time, or its curve is not known', () => {
  assert.equal(
    storageAdvice(
      sample,
      planFor(sample, 'Desc_SynthPlate_C', '60', { buildingId: 'Build_SynthBurner_C', fuelItemId: 'Desc_SynthMash_C' }),
    ),
    null,
  );
});
