// Counts the work a sandbox does, the same on every machine, so the build can
// hold built-in games to the server's budget without depending on its speed.
import { createSandbox, type Executor, type SandboxOptions } from '@aprovan/rules-sandbox';

/**
 * The clock id the sandbox's engine asks for more fuel with. The sandbox
 * doesn't report fuel, so this listens in. `createMetered` fails if an update
 * of the sandbox changes how that works.
 */
const REFILL = 0x7fff;

let slices = 0;
let listening = false;

function listen() {
  if (listening) return;
  listening = true;
  const instantiate = WebAssembly.instantiate as (...a: unknown[]) => Promise<unknown>;
  WebAssembly.instantiate = ((source: unknown, imports?: WebAssembly.Imports) => {
    const wasi = imports?.wasi_snapshot_preview1;
    const clock = wasi?.clock_time_get;
    if (wasi && typeof clock === 'function') {
      slices++;
      wasi.clock_time_get = (id: number, precision: bigint, at: number) => {
        if (id === REFILL) slices++;
        return clock(id, precision, at);
      };
    }
    return instantiate.call(WebAssembly, source, imports);
  }) as typeof WebAssembly.instantiate;
}

export interface MeteredSandbox extends Executor {
  /** Slices of fuel spent so far. Every run spends at least one. */
  slices(): number;
}

/** A sandbox in this thread that counts its fuel. Meant for one sandbox per thread. */
export async function createMetered(options?: SandboxOptions): Promise<MeteredSandbox> {
  listen();
  const box = await createSandbox(options);
  const before = slices;
  await box.run('() => { let n = 0; for (let i = 0; i < 200000; i++) n += i; return n; }', []);
  if (slices - before < 2) throw new Error("Can't count the sandbox's fuel in scripts/meter.ts");
  return { run: box.run, fold: box.fold, slices: () => slices };
}

/**
 * Milliseconds of the server's time the build charges for one slice of fuel.
 * Heavy games took about 20 to 30 at half a CPU, so this leaves room for a
 * slower host.
 */
export const SLICE_MS = 40;

export interface MeterData {
  wasm: string;
  ticks: number;
  memoryBytes: number;
  /** One Int32 that counts slices across restarts of the worker. */
  spent: SharedArrayBuffer;
}
