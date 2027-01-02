// The worker side of one code generator. The build bundles this with each
// `scripts/puzzles/<slug>.ts` that exports `supply`.
import { readFileSync } from 'node:fs';
import { setPriority } from 'node:os';
import { getHeapStatistics } from 'node:v8';
import { parentPort, workerData } from 'node:worker_threads';
import type { CodeGenerator } from 'zolvery/platform';
import { createMaker, infoOf, type LineMaker, type MakerAsk, type MakerLimits } from './maker';

export interface MakerData {
  limits: MakerLimits;
  /** Rest `rest` times as long as worked after each `sliceMs`. */
  sliceMs: number;
  rest: number;
  heapMb: number;
}

export type ToMaker = { know: unknown[] } | { make: MakerAsk };
export type FromMaker = { ok: unknown } | { error: string };

/** Runs in the worker once the generator's file has loaded. */
export function serveMaker(
  slug: string,
  supply: CodeGenerator,
  lines: LineMaker | null,
  shipped: string,
) {
  const port = parentPort!;
  const { limits, sliceMs, rest, heapMb } = workerData as MakerData;
  const reply = (m: FromMaker) => port.postMessage(m);
  const fail = (e: unknown) => reply({ error: String((e as Error)?.message ?? e).slice(0, 500) });

  let since = performance.now();
  let calls = 0;
  const nap = new Int32Array(new SharedArrayBuffer(4));
  const pace = () => {
    const worked = performance.now() - since;
    if (worked < sliceMs) return;
    // The server's own heap flag overrides a worker's limit, so it is held here.
    if (getHeapStatistics().used_heap_size > (heapMb + 8) * 1024 * 1024) {
      reply({ error: `The generator used more than ${heapMb} MB` });
      process.exit(1);
    }
    if (rest > 0) Atomics.wait(nap, 0, 0, Math.min(worked, sliceMs * 4) * rest);
    since = performance.now();
  };
  // The bundled copies of chance and search call this, so long searches rest too.
  (globalThis as any).__pace = () => {
    if (++calls % 64 === 0) pace();
  };
  if (rest > 0) {
    try {
      // On Linux this lowers the priority of this thread alone.
      const tid = /^(\d+)/.exec(readFileSync('/proc/thread-self/stat', 'utf8'))?.[1];
      if (tid) setPriority(Number(tid), 19);
    } catch {}
  }

  let maker: ReturnType<typeof createMaker>;
  try {
    maker = createMaker(
      { slug, supply, lines, shipped: shipped ? shipped.split('\n') : [] },
      limits,
      pace,
    );
  } catch (e) {
    fail(e);
    return;
  }
  port.on('message', async (m: ToMaker) => {
    since = performance.now();
    try {
      if ('know' in m) {
        await maker.know(m.know as any[]);
        reply({ ok: null });
      } else reply({ ok: await maker.make(m.make) });
    } catch (e) {
      fail(e);
    }
  });
  reply({ ok: infoOf(supply) });
}
