import { readFile } from 'node:fs/promises';
import { parentPort, workerData } from 'node:worker_threads';
import { createSandbox, serveWorker } from '@aprovan/rules-sandbox';
import type { WorkerData } from './core/worker';

const { wasm, ticks, memoryBytes } = workerData as WorkerData;
serveWorker(
  parentPort!,
  readFile(wasm).then((bytes) => createSandbox({ wasm: bytes, limits: { ticks, memoryBytes } })),
);
