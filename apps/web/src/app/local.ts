import { type Executor, type Rules, remoteExecutor, sandboxRules } from 'zolvery/runtime';

let executor: Executor | undefined;

/** One worker serves every local match on the page. */
export function localExecutor(): Executor {
  if (!executor) {
    const w = new Worker(new URL('./rules.worker.ts', import.meta.url), { type: 'module' });
    const remote = remoteExecutor({
      post: (m) => w.postMessage(m),
      listen: (h) => w.addEventListener('message', (e) => h(e.data)),
    });
    w.addEventListener('error', () => {
      remote.abort("The game couldn't start");
      w.terminate();
      executor = undefined;
    });
    executor = remote;
  }
  return executor;
}

/** Rules that run on this device. */
export const localRules = (program: string): Rules => sandboxRules(localExecutor(), program);

export async function fetchRules(url: string): Promise<Rules> {
  const res = await fetch(url);
  if (!res.ok) throw new Error("This game couldn't be downloaded");
  return localRules(await res.text());
}
