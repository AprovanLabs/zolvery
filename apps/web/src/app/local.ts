import { connectWorker, createWorker, isSandboxError } from '@aprovan/rules-sandbox/host';
import { ExecError, type Executor, type Rules, sandboxRules } from 'zolvery/runtime';
import { gameDataAt } from './data';

// One worker serves every local match on the page. The sandbox's own budget
// normally stops a run first; `timeoutMs` is the wall-clock backstop.
const worker = createWorker(
  () =>
    connectWorker(new Worker(new URL('./rules.worker.ts', import.meta.url), { type: 'module' })),
  { timeoutMs: 10_000, startMs: 60_000, queue: 256, waitMs: 60_000 },
);
const executor: Executor = {
  run: (program, args, limits) =>
    worker.run(program, args, limits).catch((e) => {
      throw isSandboxError(e) ? new ExecError(e.kind, e.message) : e;
    }),
};

export const localExecutor = (): Executor => executor;

/** Rules that run on this device. */
export const localRules = (program: string): Rules => sandboxRules(localExecutor(), program);

export async function fetchRules(url: string): Promise<Rules> {
  const res = await fetch(url);
  if (!res.ok) throw new Error("This game couldn't be downloaded");
  return sandboxRules(localExecutor(), await res.text(), gameDataAt(url) ?? undefined);
}
