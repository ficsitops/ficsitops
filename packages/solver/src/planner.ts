import type { loadProductionDataset } from './load-dataset.ts';
import type { FactoryRequest, FactoryResult } from './plan-factory.ts';
import type { WorkerRequest, WorkerResponse } from './planner-worker.ts';

type LoadResult = Awaited<ReturnType<typeof loadProductionDataset>>;
type Port = Pick<Worker, 'postMessage' | 'terminate' | 'onmessage' | 'onerror'>;
type Pending = { resolve: (value: never) => void; reject: (error: Error) => void };
type Job = { request: FactoryRequest; resolve: (result: FactoryResult | null) => void; reject: (error: Error) => void };

export function createPlanner(worker: Port) {
  const pending = new Map<number, Pending>();
  let lastId = 0;
  let stopped: Error | undefined;
  let running = false;
  let next: Job | undefined;
  let revision = 0;

  function stop(error: Error) {
    stopped ??= error;
    worker.terminate();
    for (const { reject } of pending.values()) reject(stopped);
    pending.clear();
    next?.reject(stopped);
    next = undefined;
  }
  worker.onerror = (event) => stop(new Error(event.message || 'The planner worker stopped'));
  worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
    const entry = pending.get(data.id);
    pending.delete(data.id);
    if ('error' in data) entry?.reject(new Error(data.error));
    else entry?.resolve(data.value as never);
  };
  function send<T>(
    message: { kind: 'load'; dataset: unknown } | { kind: 'plan'; request: FactoryRequest },
  ): Promise<T> {
    if (stopped) return Promise.reject(stopped);
    return new Promise((resolve, reject) => {
      const id = ++lastId;
      pending.set(id, { resolve, reject });
      worker.postMessage({ ...message, id } satisfies WorkerRequest);
    });
  }
  function run(job: Job) {
    const mine = revision;
    running = true;
    send<FactoryResult>({ kind: 'plan', request: job.request })
      .then(
        (result) => job.resolve(mine === revision ? result : null),
        (error: Error) => {
          if (stopped || mine === revision) job.reject(error);
          else job.resolve(null);
        },
      )
      .finally(() => {
        running = false;
        const waiting = next;
        next = undefined;
        if (waiting) run(waiting);
      });
  }

  return {
    load(dataset: unknown): Promise<LoadResult> {
      revision += 1;
      next?.resolve(null);
      next = undefined;
      return send<LoadResult>({ kind: 'load', dataset });
    },
    plan(request: FactoryRequest): Promise<FactoryResult | null> {
      if (stopped) return Promise.reject(stopped);
      revision += 1;
      return new Promise((resolve, reject) => {
        const job = { request, resolve, reject };
        if (!running) return run(job);
        next?.resolve(null);
        next = job;
      });
    },
    ask: (request: FactoryRequest) => send<FactoryResult>({ kind: 'plan', request }),
    close: () => stop(new Error('The planner was closed')),
  };
}
