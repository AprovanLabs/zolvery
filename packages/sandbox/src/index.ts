import { DEFAULT_STACK_SIZE, Intrinsics, JSException, MAX_STACK_SIZE, QuickJS } from 'quickjs-wasi';
import { loadWasm } from '#wasm';
import { meter, REFILL, SLICE } from './meter';

/** Identifies the engine. Results are reproducible only on the same engine. */
export const ENGINE = 'quickjs-wasi@3.12.0';

export interface Limits {
  /**
   * Deterministic work budget for one run, counted in interpreter interrupt
   * checks. One check is roughly 10,000 operations. It also sets how much work
   * builtins may do between checks.
   */
  ticks: number;
  memoryBytes: number;
  stackBytes: number;
  /** Largest accepted program, in characters. */
  programChars: number;
  /** Largest accepted input, in characters of JSON. */
  inputChars: number;
  /** Largest accepted output, in characters of JSON. */
  outputChars: number;
}

export const DEFAULT_LIMITS: Readonly<Limits> = {
  ticks: 2000,
  memoryBytes: 32 * 1024 * 1024,
  stackBytes: DEFAULT_STACK_SIZE,
  programChars: 4 * 1024 * 1024,
  inputChars: 2 * 1024 * 1024,
  outputChars: 2 * 1024 * 1024,
};

/**
 * `budget`, `memory`, and `size`: a limit was hit. `program`: the program is
 * malformed or failed to load. `thrown`: the function threw. `engine`: the
 * engine itself failed.
 */
export type FailureKind = 'budget' | 'memory' | 'size' | 'program' | 'thrown' | 'engine';

export class SandboxError extends Error {
  readonly kind: FailureKind;
  constructor(kind: FailureKind, message: string) {
    super(message);
    this.name = 'SandboxError';
    this.kind = kind;
  }
}

export interface Sandbox {
  /**
   * Calls `program(...args)` in a fresh engine instance and resolves to its
   * JSON result. `program` is a classic script whose completion value is a
   * synchronous function, such as `(state, move, seed) => ({ ...state, move })`.
   * Nothing survives between runs. The program has no clock, randomness, or I/O.
   * Rejects with a `SandboxError`.
   */
  run(program: string, args: readonly unknown[], limits?: Partial<Limits>): Promise<unknown>;
}

export interface SandboxOptions {
  limits?: Partial<Limits>;
  /** The engine binary. Defaults to loading `quickjs-wasi/quickjs.wasm`. */
  wasm?: BufferSource;
}

const MAX_MESSAGE = 500;
// Fuel for one run, in calls and loop iterations inside the engine. The allowance covers
// starting the engine and loading the program. Ordinary code runs out of ticks
// first; fuel stops builtins that do a lot of work without a tick.
const FUEL_BASE = 20_000_000;
const FUEL_PER_TICK = 250_000;
const INTRINSICS =
  (Intrinsics.ALL &
    ~(
      Intrinsics.DATE |
      Intrinsics.PROMISE |
      Intrinsics.WEAK_REF |
      Intrinsics.PERFORMANCE |
      Intrinsics.DOM_EXCEPTION
    )) >>>
  0;

// The engine's own clock and entropy are fixed too, so nothing below the
// JavaScript layer can vary between runs.
const wasi = (memory: WebAssembly.Memory, refill: () => boolean) => ({
  clock_time_get(id: number, _precision: bigint, ptr: number) {
    if (id === REFILL) return refill() ? 1 : 0;
    new DataView(memory.buffer).setBigUint64(ptr, 0n, true);
    return 0;
  },
  random_get(ptr: number, len: number) {
    new Uint8Array(memory.buffer, ptr, len).fill(0);
    return 0;
  },
  fd_write() {
    return 8; // EBADF
  },
});

// Runs before the program and keeps its own references, so the program
// cannot change how results and errors are encoded.
const PRELUDE = `(() => {
  'use strict';
  const { parse, stringify } = JSON;
  const { apply } = Reflect;
  const str = String;
  const slice = Function.prototype.call.bind(String.prototype.slice);
  Math.random = () => { throw new Error('Math.random is not available'); };
  String.prototype.localeCompare = function (o) {
    const a = str(this), b = str(o);
    return a < b ? -1 : a > b ? 1 : 0;
  };
  delete globalThis.SharedArrayBuffer;
  delete globalThis.queueMicrotask;
  return (fn, input, max) => {
    try {
      const json = stringify(apply(fn, undefined, parse(input)));
      if (json === undefined) return 'vnull';
      return json.length > max ? 's' : 'v' + json;
    } catch (e) {
      let m = '';
      try { m = str(e !== null && typeof e === 'object' ? e.message : e); } catch {}
      return 'e' + slice(m, 0, ${MAX_MESSAGE});
    }
  };
})()`;

function classify(message: string, fallback: FailureKind): SandboxError {
  if (message === 'out of memory') {
    return new SandboxError('memory', 'The program used too much memory');
  }
  if (message === 'Maximum call stack size exceeded') {
    return new SandboxError('memory', 'The program recursed too deeply');
  }
  return new SandboxError(fallback, message.slice(0, MAX_MESSAGE) || 'The program failed');
}

const compile = (bytes: BufferSource) =>
  WebAssembly.compile(
    meter(
      ArrayBuffer.isView(bytes)
        ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
        : new Uint8Array(bytes),
    ),
  );

let shared: Promise<WebAssembly.Module> | undefined;
const loadShared = () =>
  (shared ??= loadWasm()
    .then(compile)
    .catch((e) => {
      shared = undefined;
      throw e;
    }));

export async function createSandbox(options: SandboxOptions = {}): Promise<Sandbox> {
  const wasm = options.wasm === undefined ? await loadShared() : await compile(options.wasm);
  const base = { ...DEFAULT_LIMITS, ...options.limits };

  return {
    async run(program, args, overrides) {
      const limits = overrides ? { ...base, ...overrides } : base;
      if (program.length > limits.programChars) {
        throw new SandboxError('size', 'The program is too large');
      }
      const input = JSON.stringify(args);
      if (input.length > limits.inputChars)
        throw new SandboxError('size', 'The input is too large');

      let ticks = 0;
      // The engine starts with one slice.
      let slices = Math.ceil((FUEL_BASE + limits.ticks * FUEL_PER_TICK) / SLICE) - 1;
      const spent = () => ticks > limits.ticks || slices < 0;
      const refill = () => --slices >= 0;
      let phase: FailureKind = 'program';
      const budget = () => new SandboxError('budget', 'The program ran too long');
      const vm = await QuickJS.create({
        wasm,
        wasi: (memory) => wasi(memory, refill),
        intrinsics: INTRINSICS,
        timezoneOffset: 0,
        memoryLimit: limits.memoryBytes,
        maxStackSize: Math.max(1, Math.min(limits.stackBytes, MAX_STACK_SIZE)),
        interruptHandler: () => ++ticks > limits.ticks,
      });
      try {
        const call = vm.evalCode(PRELUDE, 'prelude.js');
        const fn = vm.evalCode(program, 'program.js');
        if (spent()) throw budget();
        if (!fn.isFunction) {
          throw new SandboxError('program', 'The program must evaluate to a function');
        }
        if (fn.className === 'AsyncFunction') {
          throw new SandboxError('program', 'The program must be synchronous');
        }
        phase = 'thrown';
        const out = vm
          .callFunction(
            call,
            vm.getUndefined(),
            fn,
            vm.newString(input),
            vm.newNumber(limits.outputChars),
          )
          .toString();
        if (spent()) throw budget();
        if (out === 's') throw new SandboxError('size', 'The output is too large');
        if (out[0] === 'e') throw classify(out.slice(1), 'thrown');
        return JSON.parse(out.slice(1));
      } catch (e) {
        if (e instanceof SandboxError) throw e;
        if (spent()) throw budget();
        if (e instanceof JSException) throw classify(String(e.message), phase);
        throw new SandboxError('engine', 'The engine failed');
      } finally {
        vm.dispose();
      }
    },
  };
}
