// Runs the publish checks on built-in games, held to the server's budget.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { connectWorker } from '@aprovan/rules-sandbox/host';
import { build } from 'esbuild';
import type { GameSource, KitBuild } from 'zolvery/compile';
import { checkGame, encodeSource, localCrossCheck, type Metered, TEST_TICKS } from 'zolvery/maker';
import { sourceProblem } from 'zolvery/platform';
import type { DataFiles } from 'zolvery/runtime';
import { BUDGET } from '../apps/server/src/core/config';
import { createRulesQueue, type RulesQueue } from '../apps/server/src/core/queue';
import { workerData } from '../apps/server/src/core/worker';
import { type MeterData, SLICE_MS } from './meter';

export interface Checker extends RulesQueue {
  /** Estimated milliseconds on the server of every run so far. */
  spent(): number;
}

/** A rules worker that estimates what its runs would cost the server. */
export function checker(file: URL, wasm: string): Checker {
  const spent = new SharedArrayBuffer(4);
  const slices = new Int32Array(spent);
  const queue = createRulesQueue(
    () =>
      connectWorker(
        new Worker(file, { workerData: { ...workerData(wasm), spent } satisfies MeterData }),
      ),
    // Generous, since every core is busy during a build. Fuel holds the real limit.
    { queue: 8, waitMs: 60_000, timeoutMs: 60_000, idleMs: 60_000 },
  );
  return { ...queue, spent: () => Atomics.load(slices, 0) * SLICE_MS };
}

export const wasm = createRequire(
  createRequire(import.meta.url).resolve('@aprovan/rules-sandbox/package.json'),
).resolve('quickjs-wasi/quickjs.wasm');

const meterFile = resolve('node_modules/.cache/zolvery/meter-worker.mjs');

/** Bundles the metered worker and returns a way to start checkers. */
export async function checkers(): Promise<() => Checker> {
  await build({
    entryPoints: [resolve('scripts/meter-worker.ts')],
    outfile: meterFile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    packages: 'external',
    logLevel: 'warning',
  });
  return () => checker(pathToFileURL(meterFile), wasm);
}

/** Runs the checks a remix of this game must pass before it can be published. */
export async function checkRules(
  rules: Checker,
  kit: KitBuild,
  source: GameSource,
  data: DataFiles,
) {
  const bad = sourceProblem(encodeSource(source));
  if (bad) throw new Error(bad);
  const kept = Object.keys(data).length > 0;
  // Tests in the sandbox are handed all of a game's data at once.
  const room = kept ? { inputChars: 12 * 1024 * 1024, memoryBytes: 96 * 1024 * 1024 } : {};
  const testExecutor: Metered = {
    spent: rules.spent,
    run: (p, a) => rules.run(p, a, { ticks: TEST_TICKS, ...room }),
  };
  const { report } = await checkGame(source, kit, rules, {
    ...(kept ? { data } : {}),
    testExecutor,
    frameBytes: BUDGET.compile.frameBytes,
    limits: { ms: BUDGET.compile.checkMs, waitMs: Infinity },
    // Real-time games must replay the same in the sandbox as in native code.
    extra: [localCrossCheck()],
  });
  if (!report.ok)
    throw new Error(
      report.problems.map((p) => (p.file ? `${p.file}: ${p.message}` : p.message)).join('\n'),
    );
}
