// Runs compiles one at a time and keeps esbuild inside the memory budget.
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { CompileError, type KitBuild, stopCompiler } from 'zolvery/compile';
import { ExecError } from 'zolvery/runtime';
import { BUDGET } from '../core/config';

type Limits = typeof BUDGET.compile;

const busy = () => new ExecError('busy', 'The server is busy');

/** Resident memory of esbuild's process. Zero off Linux. */
export function compilerMemory(): number {
  let most = 0;
  let pids: string[] = [];
  try {
    pids = readFileSync(`/proc/${process.pid}/task/${process.pid}/children`, 'utf8').split(' ');
  } catch {}
  for (const pid of pids) {
    if (!pid) continue;
    try {
      const rss = /VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, 'utf8'));
      // Only one esbuild runs at a time. A stopped one can linger for a moment.
      most = Math.max(most, Number(rss?.[1] ?? 0) * 1024);
    } catch {}
  }
  return most;
}

export interface Gate {
  /** Waits for a turn and returns the function that ends it. `owner` may hold one waiting job. */
  enter(owner: string): Promise<() => void>;
  run<T>(owner: string, work: () => Promise<T>): Promise<T>;
  close(): void;
}

/** A bounded queue that lets one job run at a time. */
export function createGate(o: Pick<Limits, 'queue' | 'waitMs'>): Gate {
  const waiting: { owner: string; go: () => void; no: (e: Error) => void }[] = [];
  let active = false;
  let closed = false;
  const lease = () => {
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      const next = waiting.shift();
      if (next) next.go();
      else active = false;
    };
  };
  const enter = async (owner: string) => {
    if (closed) throw busy();
    if (!active) {
      active = true;
      return lease();
    }
    if (waiting.length >= o.queue || waiting.some((w) => w.owner === owner)) throw busy();
    await new Promise<void>((go, no) => {
      const done = (fn: () => void) => () => {
        clearTimeout(timer);
        fn();
      };
      const job = { owner, go: done(go), no: (e: Error) => done(() => no(e))() };
      const timer = setTimeout(() => {
        waiting.splice(waiting.indexOf(job), 1);
        no(busy());
      }, o.waitMs);
      waiting.push(job);
    });
    return lease();
  };
  return {
    enter,
    async run(owner, work) {
      const leave = await enter(owner);
      try {
        return await work();
      } finally {
        leave();
      }
    },
    close() {
      closed = true;
      for (const w of waiting.splice(0)) w.no(busy());
    },
  };
}

export interface Compiler {
  /**
   * Runs one job. Call `compiled` once esbuild is no longer needed: its memory
   * is freed and the next compile may start.
   */
  run<T>(
    owner: string,
    work: (kit: KitBuild, compiled: () => Promise<void>) => Promise<T>,
  ): Promise<T>;
  close(): void;
}

export function createCompiler(
  kitFile: string,
  o: Limits = BUDGET.compile,
  memory = compilerMemory,
): Compiler {
  const gate = createGate(o);
  // Go collects sooner and uses one thread, which trades a little speed for memory.
  process.env.GOMEMLIMIT ??= `${Math.round((o.memoryBytes * 0.75) / 1048576)}MiB`;
  process.env.GOMAXPROCS ??= '1';

  return {
    async run(owner, work) {
      const leave = await gate.enter(owner);
      let watch: NodeJS.Timeout | undefined;
      let stopped: string | null = null;
      let holding = true;
      const compiled = async () => {
        if (!holding) return;
        holding = false;
        clearInterval(watch);
        await stopCompiler();
        leave();
        // Work that carried on past a failed build stops here.
        if (stopped) throw new CompileError([{ message: stopped }]);
      };
      try {
        // Read per job, so the kit isn't held while idle.
        const kit: KitBuild = JSON.parse(await readFile(kitFile, 'utf8'));
        // Each job starts with a fresh esbuild, so memory left by earlier work doesn't count.
        await stopCompiler();
        const started = Date.now();
        // Keeps watching, since a job that ignores one failure may start esbuild again.
        watch = setInterval(() => {
          if (stopped === null) {
            if (Date.now() - started > o.killMs) stopped = 'This game took too long to build';
            else if (memory() > o.memoryBytes) stopped = 'This game needs too much memory to build';
            else return;
          }
          void stopCompiler();
        }, 25);
        const out = await work(kit, compiled);
        if (stopped) throw new CompileError([{ message: stopped }]);
        return out;
      } catch (e) {
        if (stopped) throw new CompileError([{ message: stopped }]);
        throw e;
      } finally {
        await compiled();
      }
    },
    close: () => gate.close(),
  };
}
