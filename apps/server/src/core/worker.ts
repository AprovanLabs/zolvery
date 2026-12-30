import { Worker } from 'node:worker_threads';
import { connectWorker, type WorkerHandle } from '@aprovan/rules-sandbox/host';
import { BUDGET } from './config';

export interface WorkerData {
  wasm: string;
  ticks: number;
  memoryBytes: number;
}

export function spawnWorker(file: URL, wasm: string): WorkerHandle {
  const { ticks, memoryBytes, workerHeapMb } = BUDGET.rules;
  return connectWorker(
    new Worker(file, {
      workerData: { wasm, ticks, memoryBytes } satisfies WorkerData,
      resourceLimits: { maxOldGenerationSizeMb: workerHeapMb, maxYoungGenerationSizeMb: 8 },
    }),
  );
}
