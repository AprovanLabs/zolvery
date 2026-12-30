import { Worker } from 'node:worker_threads';
import { remoteExecutor } from 'zolvery/runtime';
import { BUDGET } from './config';
import type { WorkerHandle } from './queue';

export interface WorkerData {
  wasm: string;
  ticks: number;
  memoryBytes: number;
}

export function spawnWorker(file: URL, wasm: string): WorkerHandle {
  const { ticks, memoryBytes, workerHeapMb } = BUDGET.rules;
  const w = new Worker(file, {
    workerData: { wasm, ticks, memoryBytes } satisfies WorkerData,
    resourceLimits: { maxOldGenerationSizeMb: workerHeapMb, maxYoungGenerationSizeMb: 8 },
  });
  w.unref();
  const remote = remoteExecutor({
    post: (m) => w.postMessage(m),
    listen: (h) => w.on('message', h),
  });
  w.on('error', (e) => remote.abort(e.message));
  w.on('exit', () => remote.abort('The rules worker stopped'));
  return {
    ...remote,
    run(program, args, limits) {
      w.ref();
      return remote.run(program, args, limits).finally(() => w.unref());
    },
    kill: () => void w.terminate(),
  };
}
