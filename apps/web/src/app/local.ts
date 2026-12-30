import {
  type Executor,
  type Rules,
  remoteExecutor,
  sandboxRules,
  superviseWorker,
} from 'zolvery/runtime';

// One worker serves every local match on the page. The sandbox's own budget
// normally stops a run first; `killMs` is the wall-clock backstop.
const executor = superviseWorker(
  () => {
    const w = new Worker(new URL('./rules.worker.ts', import.meta.url), { type: 'module' });
    const remote = remoteExecutor({
      post: (m) => w.postMessage(m),
      listen: (h) => w.addEventListener('message', (e) => h(e.data)),
    });
    w.addEventListener('error', () => remote.abort("The game couldn't start"));
    return { ...remote, kill: () => w.terminate() };
  },
  { killMs: 10_000, startMs: 60_000 },
);

export const localExecutor = (): Executor => executor;

/** Rules that run on this device. */
export const localRules = (program: string): Rules => sandboxRules(localExecutor(), program);

export async function fetchRules(url: string): Promise<Rules> {
  const res = await fetch(url);
  if (!res.ok) throw new Error("This game couldn't be downloaded");
  return localRules(await res.text());
}
