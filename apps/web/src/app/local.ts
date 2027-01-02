import {
  connectWorker,
  createWorker,
  DEFAULT_WORKER,
  isSandboxError,
  type WorkerHandle,
} from '@aprovan/rules-sandbox/host';
import { ExecError, type Executor, type Rules, sandboxRules } from 'zolvery/runtime';
import { gameDataAt } from './data';

const spawn = () =>
  connectWorker(new Worker(new URL('./rules.worker.ts', import.meta.url), { type: 'module' }));

// A worker started ahead of the first call, which then takes it over.
let spare: { handle: WorkerHandle; timer: ReturnType<typeof setTimeout> } | null = null;
const take = () => {
  if (!spare) return null;
  const { handle, timer } = spare;
  clearTimeout(timer);
  spare = null;
  return handle;
};

// One worker serves every local match on the page. The sandbox's own budget
// normally stops a run first; `timeoutMs` is the wall-clock backstop.
const worker = createWorker(() => take() ?? spawn(), {
  timeoutMs: 10_000,
  startMs: 60_000,
  queue: 256,
  waitMs: 60_000,
});

/** Loads the rules engine before anything runs in it. An unused one stops like an idle one. */
function warm() {
  const { alive, busy } = worker.stats();
  if (spare || alive || busy) return;
  let handle: WorkerHandle;
  try {
    handle = spawn();
  } catch {
    // The first call tries again and reports why.
    return;
  }
  const drop = () => {
    if (spare?.handle === handle) take()?.kill();
  };
  spare = { handle, timer: setTimeout(drop, DEFAULT_WORKER.idleMs) };
  void handle.gone?.then(drop);
}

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
  warm();
  const res = await fetch(url);
  if (!res.ok) throw new Error("This game couldn't be downloaded");
  return sandboxRules(localExecutor(), await res.text(), gameDataAt(url) ?? undefined);
}
