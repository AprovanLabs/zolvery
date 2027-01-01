import { parentPort, workerData } from 'node:worker_threads';
import { createSandbox, serveWorker } from '@aprovan/rules-sandbox';
import { sandboxOptions } from './core/sandbox';
import type { WorkerData } from './core/worker';

serveWorker(parentPort!, sandboxOptions(workerData as WorkerData).then(createSandbox));
