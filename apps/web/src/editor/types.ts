import type { SourceFiles } from 'zolvery/platform';
import type { LanguageCalls } from './language';

export interface Language {
  call<K extends keyof LanguageCalls>(
    call: K,
    input: LanguageCalls[K]['in'],
  ): Promise<LanguageCalls[K]['out'] | null>;
  close(): void;
}

/** Text files small enough to type check. */
export function checkable(files: SourceFiles): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [path, f] of Object.entries(files)) {
    if (typeof f === 'string' && /\.(tsx?|jsx?|json)$/.test(path)) out[path] = f;
  }
  return out;
}

/** Starts the TypeScript worker. Calls resolve to null when it is unavailable. */
export function startLanguage(): Language {
  const w = new Worker(new URL('./language.worker.ts', import.meta.url), { type: 'module' });
  const waiting = new Map<number, (v: any) => void>();
  let next = 0;
  let dead = false;
  const close = () => {
    dead = true;
    w.terminate();
    for (const done of waiting.values()) done(null);
    waiting.clear();
  };
  w.onmessage = ({ data }) => {
    waiting.get(data.id)?.(data.error ? null : data.value);
    waiting.delete(data.id);
  };
  w.onerror = close;
  return {
    call: (call, input) =>
      new Promise((done) => {
        if (dead) return done(null);
        waiting.set(++next, done);
        w.postMessage({ id: next, call, input });
      }),
    close,
  };
}
