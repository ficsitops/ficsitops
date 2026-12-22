import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import loadHighs from 'highs';
import { highsSolver } from '../../../packages/solver/src/linear-program.ts';
import { loadProductionDataset } from '../../../packages/solver/src/load-dataset.ts';
import { planFactory } from '../../../packages/solver/src/plan-factory.ts';
import { defaultDraft, draftRequest } from './game-data.ts';
import { planGraph } from './plan-graph.ts';
import { buildStages, columnTitles } from './stages.ts';

const solve = highsSolver(await loadHighs());
const installed = process.env.FICSITOPS_INSTALLED_DATASET;

test('stages follow the graph, and changing a rate moves nothing', { skip: !installed }, async () => {
  const loaded = await loadProductionDataset(JSON.parse(readFileSync(installed!, 'utf8')));
  assert.ok(loaded.ok);
  const graphFor = (rate: string) => {
    const targets = ['Desc_SpaceElevatorPart_7_C', 'Desc_SpaceElevatorPart_9_C', 'Desc_Computer_C'].map(
      (itemId, key) => ({ key, itemId, rate }),
    );
    const { request } = draftRequest(loaded, { ...defaultDraft(loaded), targets });
    const plan = planFactory(loaded, request!, solve);
    assert.ok(plan.status === 'optimal');
    return planGraph(plan, request!, loaded.operations);
  };
  const graph = graphFor('2');
  assert.deepEqual(graphFor('3.7').nodes, graph.nodes);
  const stages = buildStages(graph);
  assert.equal(stages.flatMap(({ nodes }) => nodes).length, graph.nodes.filter(({ kind }) => kind === 'recipe').length);
  assert.deepEqual(
    stages.map(({ stage }) => stage),
    stages.map(({ stage }) => stage).sort((a, b) => a - b),
  );
  const titles = columnTitles(graph);
  assert.deepEqual([titles[0], titles.at(-1), titles.length], ['Resources', 'Targets', graph.layers]);
});
