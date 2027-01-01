// The rules worker of the build. It adds the fuel each run spent to a shared counter.
import { readFile } from 'node:fs/promises';
import { parentPort, workerData } from 'node:worker_threads';
import { serveWorker } from '@aprovan/rules-sandbox';
import { createMetered, type MeterData } from './meter';

const { wasm, ticks, memoryBytes, spent } = workerData as MeterData;
const total = new Int32Array(spent);

serveWorker(
  parentPort!,
  readFile(wasm)
    .then((bytes) => createMetered({ wasm: bytes, limits: { ticks, memoryBytes } }))
    .then((box) => ({
      fold: box.fold,
      async run(program, args, limits) {
        const before = box.slices();
        try {
          return await box.run(program, args, limits);
        } finally {
          Atomics.add(total, 0, box.slices() - before);
        }
      },
    })),
);
