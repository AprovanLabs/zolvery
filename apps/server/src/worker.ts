import { readFile } from 'node:fs/promises';
import { parentPort, workerData } from 'node:worker_threads';
import { createSandbox } from '@zolvery/sandbox';
import { serveExecutor } from 'zolvery/runtime';
import type { WorkerData } from './core/worker';

const { wasm, ticks, memoryBytes } = workerData as WorkerData;
serveExecutor(
  { post: (m) => parentPort!.postMessage(m), listen: (h) => parentPort!.on('message', h) },
  readFile(wasm).then((bytes) => createSandbox({ wasm: bytes, limits: { ticks, memoryBytes } })),
);
