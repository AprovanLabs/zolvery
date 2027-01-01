import { Worker } from 'node:worker_threads';
import { connectWorker, type WorkerHandle } from '@aprovan/rules-sandbox/host';
import { BUDGET } from './config';

export interface WorkerData {
  wasm: string;
  ticks: number;
  memoryBytes: number;
  bytecodeCacheBytes: number;
}

/** What every rules worker starts with, on the server, in the build, and in tools. */
export function workerData(wasm: string): WorkerData {
  const { ticks, memoryBytes, bytecodeCacheBytes } = BUDGET.rules;
  return { wasm, ticks, memoryBytes, bytecodeCacheBytes };
}

export function spawnWorker(file: URL, wasm: string): WorkerHandle {
  return connectWorker(
    new Worker(file, {
      workerData: workerData(wasm),
      resourceLimits: {
        maxOldGenerationSizeMb: BUDGET.rules.workerHeapMb,
        maxYoungGenerationSizeMb: 8,
      },
    }),
  );
}
