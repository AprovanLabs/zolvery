// Counts the work a sandbox does, the same on every machine, so the build can
// hold built-in games to the server's budget without depending on its speed.
import { createHash } from 'node:crypto';
import {
  type BytecodeCache,
  createSandbox,
  type Executor,
  type SandboxOptions,
} from '@aprovan/rules-sandbox';
import type { WorkerData } from '../apps/server/src/core/worker';

/**
 * The clock id the sandbox's engine asks for more fuel with. The sandbox
 * doesn't report fuel, so this listens in. `createMetered` fails if an update
 * of the sandbox changes how that works.
 */
const REFILL = 0x7fff;

/**
 * The engine's global holding the fuel left in its slice. A run from cached
 * bytecode is charged for parsing through it, past the refill hook.
 */
const FUEL = 'fuel';

/** Programs whose cost of parsing is remembered. */
const REMEMBERED = 500;

const broken = () => new Error("Can't count the sandbox's fuel in scripts/meter.ts");

interface Engine {
  slices: number;
  /** Fuel in one slice. */
  slice: number;
  /** Fuel spent when the sandbox last read it. */
  read: number;
  /** Fuel left before and after the sandbox last set it. */
  set?: [number, number];
}

let slices = 0;
let engines: Engine[] = [];
let listening = false;

function listen() {
  if (listening) return;
  listening = true;
  const instantiate = WebAssembly.instantiate as (...a: unknown[]) => Promise<unknown>;
  WebAssembly.instantiate = (async (source: unknown, imports?: WebAssembly.Imports) => {
    const wasi = imports?.wasi_snapshot_preview1;
    const clock = wasi?.clock_time_get;
    if (!wasi || typeof clock !== 'function') return instantiate.call(WebAssembly, source, imports);
    const engine: Engine = { slices: 1, slice: 0, read: 0 };
    engines.push(engine);
    wasi.clock_time_get = (id: number, precision: bigint, at: number) => {
      if (id === REFILL) engine.slices++;
      return clock(id, precision, at);
    };
    const made = (await instantiate.call(WebAssembly, source, imports)) as WebAssembly.Instance;
    const fuel = made.exports[FUEL];
    if (!(fuel instanceof WebAssembly.Global)) return made;
    engine.slice = fuel.value;
    const watched = {
      get value() {
        engine.read = engine.slices * engine.slice - fuel.value;
        return fuel.value;
      },
      set value(v: number) {
        engine.set = [fuel.value, v];
        fuel.value = v;
      },
    };
    return { exports: { ...made.exports, [FUEL]: watched } };
  }) as typeof WebAssembly.instantiate;
}

/** Slices the last engine of a run was granted without asking through the hook. */
function granted({ slice, set }: Engine, charge: number | undefined): number {
  if (!set) return 0;
  if (charge === undefined || !slice) throw broken();
  const n = (set[1] - set[0] + charge) / slice;
  if (!Number.isInteger(n) || n < 0) throw broken();
  return n;
}

export interface MeteredSandbox extends Executor {
  /** Slices of fuel spent so far. Every run spends at least one. */
  slices(): number;
}

/**
 * A sandbox in this thread that counts its fuel. Meant for one sandbox per
 * thread, running one program at a time. With a bytecode cache, a run counts
 * the same whether or not its program was cached.
 */
export async function createMetered(options?: SandboxOptions): Promise<MeteredSandbox> {
  listen();
  const box = await createSandbox(options);
  const cache: BytecodeCache | undefined = options?.bytecodeCache;
  cache?.clear();
  const charges = new Map<string, number>();
  let charged = false;

  const counted = async (
    program: string,
    limits: SandboxOptions['limits'],
    go: () => Promise<unknown>,
  ) => {
    engines = [];
    let key = '';
    if (cache) {
      if (charges.size >= REMEMBERED) {
        charges.clear();
        cache.clear();
      }
      key = createHash('sha256')
        .update(String(program), 'utf16le')
        .update(`${limits?.memoryBytes} ${limits?.stackBytes}`)
        .digest('base64');
    }
    try {
      return await go();
    } finally {
      // Engines before the last only compile the program: one parses it and
      // the next loads it. Runs are charged the difference.
      const [parse, load] = engines;
      if (engines.length > 2) charges.set(key, Math.max(0, parse.read - load.read));
      const last = engines.at(-1);
      engines = [];
      if (last) {
        if (last.set) charged = true;
        slices += last.slices + granted(last, charges.get(key));
      }
    }
  };
  const run: Executor['run'] = (program, args, limits) =>
    counted(program, limits, () => box.run(program, args, limits));
  const fold: Executor['fold'] = (program, f, limits) =>
    counted(program, limits, () => box.fold(program, f, limits));

  const before = slices;
  await run('() => { let n = 0; for (let i = 0; i < 200000; i++) n += i; return n; }', []);
  if (slices - before < 2 || (cache && !charged)) throw broken();
  return { run, fold, slices: () => slices };
}

/**
 * Milliseconds of the server's time the build charges for one slice of fuel.
 * Heavy games took about 20 to 30 at half a CPU, so this leaves room for a
 * slower host.
 */
export const SLICE_MS = 40;

export interface MeterData extends WorkerData {
  /** One Int32 that counts slices across restarts of the worker. */
  spent: SharedArrayBuffer;
}
