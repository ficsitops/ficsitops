import loadHighs from 'highs';
import wasmUrl from 'highs/runtime?url';
import { highsSolver, type LinearSolver } from './linear-program.ts';
import { loadProductionDataset } from './load-dataset.ts';
import { planFactory, type FactoryRequest } from './plan-factory.ts';

export type WorkerRequest = { id: number } & (
  { kind: 'load'; dataset: unknown } | { kind: 'plan'; request: FactoryRequest }
);
export type WorkerResponse = { id: number } & ({ value: unknown } | { error: string });

let loaded: Extract<Awaited<ReturnType<typeof loadProductionDataset>>, { ok: true }> | undefined;
let solver: Promise<LinearSolver> | undefined;

async function answer(message: WorkerRequest): Promise<unknown> {
  if (message.kind === 'load') {
    const result = await loadProductionDataset(message.dataset);
    if (result.ok) loaded = result;
    return result;
  }
  if (!loaded) throw new Error('Load a dataset before planning');
  solver ??= loadHighs({ locateFile: () => wasmUrl }).then(highsSolver);
  try {
    return planFactory(loaded, message.request, await solver);
  } catch (error) {
    solver = undefined;
    throw error;
  }
}

let queue = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<WorkerRequest>) => {
  queue = queue.then(async () => {
    let response: WorkerResponse;
    try {
      response = { id: data.id, value: await answer(data) };
    } catch (error) {
      response = { id: data.id, error: error instanceof Error ? error.message : String(error) };
    }
    self.postMessage(response);
  });
};
