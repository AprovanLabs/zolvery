// The rules worker of the build. It adds the fuel each run spent to a shared counter.
import { parentPort, workerData } from 'node:worker_threads';
import { serveWorker } from '@aprovan/rules-sandbox';
import { sandboxOptions } from '../apps/server/src/core/sandbox';
import { createMetered, type MeterData } from './meter';

const data = workerData as MeterData;
const total = new Int32Array(data.spent);

serveWorker(
  parentPort!,
  sandboxOptions(data)
    .then(createMetered)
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
