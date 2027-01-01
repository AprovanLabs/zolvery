import { readFile } from 'node:fs/promises';
import { createBytecodeCache, type SandboxOptions } from '@aprovan/rules-sandbox';
import type { WorkerData } from './worker';

/** The sandbox every rules worker runs, on the server and in the build. */
export async function sandboxOptions(data: WorkerData): Promise<SandboxOptions> {
  const { wasm, ticks, memoryBytes, bytecodeCacheBytes } = data;
  return {
    wasm: await readFile(wasm),
    limits: { ticks, memoryBytes },
    bytecodeCache: createBytecodeCache({ maxBytes: bytecodeCacheBytes }),
  };
}
