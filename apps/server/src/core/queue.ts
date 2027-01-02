import {
  createWorker,
  isSandboxError,
  SandboxError,
  type SupervisedWorker,
  type WorkerHandle,
  type WorkerOptions,
} from '@aprovan/rules-sandbox/host';
import { ExecError, type Executor, type LoadData, type Rules, sandboxRules } from 'zolvery/runtime';
import { BUDGET } from './config';
import { slots } from './limit';
import type { Observer } from './observe';

export type { WorkerHandle };

/** Runs rules one at a time behind a bounded queue. Failures are `ExecError`s. */
export interface RulesQueue extends Executor {
  run(program: string, args: readonly unknown[], limits?: { ticks?: number }): Promise<unknown>;
  rules(program: string, load?: LoadData): Rules;
  /**
   * The same worker for work that can wait, such as publish checks. Other runs
   * go first, though this work keeps a share of the time. `spent` is how long
   * its own runs took, in milliseconds, leaving out the wait.
   */
  behind(): Behind;
  stats: SupervisedWorker['stats'];
  close(): void;
}

export interface Behind extends Executor {
  run: RulesQueue['run'];
  spent(): number;
}

type Options = Pick<WorkerOptions, 'queue' | 'waitMs' | 'timeoutMs' | 'idleMs'> &
  Partial<Pick<typeof BUDGET.rules, 'behind'>>;

export function createRulesQueue(
  spawn: () => WorkerHandle,
  o: Options = BUDGET.rules,
  watch?: () => Observer['rules'] | undefined,
): RulesQueue {
  const { queue = 64, waitMs = 5000, timeoutMs, idleMs, behind = BUDGET.rules.behind } = o;
  // When the latest worker finished starting, which no run is charged for.
  let ready = 0;
  const worker = createWorker(
    () => {
      const w = spawn();
      void w.ready?.then(() => {
        ready = performance.now();
      });
      return w;
    },
    { queue, waitMs, timeoutMs, idleMs },
  );
  const busy = () => new ExecError('busy', 'The worker is busy');
  const turn = slots(1, queue, busy, waitMs, {
    share: { least: behind.share, mostMs: behind.mostMs },
  });
  const waiting = new Set<() => void>();
  let closed = false;
  const onWait = (leave: () => void) => {
    waiting.add(leave);
    return () => void waiting.delete(leave);
  };
  const live = { urgent: true, onWait };
  const later = { waitMs: behind.waitMs, onWait };

  const run = (
    program: string,
    args: readonly unknown[],
    limits: { ticks?: number } | undefined,
    charge?: (ms: number) => void,
  ): Promise<unknown> => {
    if (closed) return Promise.reject(new ExecError('busy', 'The worker is closed'));
    const heard = watch?.()?.();
    const since = heard ? performance.now() : 0;
    let started = 0;
    const done = turn(
      async () => {
        const began = performance.now();
        started = began;
        try {
          return await worker.run(program, args, limits);
        } catch (e) {
          throw isSandboxError(e) ? new ExecError(e.kind, e.message) : e;
        } finally {
          charge?.(Math.max(0, performance.now() - Math.max(began, ready)));
        }
      },
      charge ? later : live,
    );
    if (!heard) return done;
    const tell = (failed: string | null) => {
      const end = performance.now();
      const from = started || end;
      heard({ since, waited: from - since, ran: end - from, behind: !!charge, failed });
    };
    return done.then(
      (v) => {
        tell(null);
        return v;
      },
      (e) => {
        tell(e instanceof ExecError ? e.kind : 'unexpected');
        throw e;
      },
    );
  };
  const rules: RulesQueue = {
    run: (program, args, limits) => run(program, args, limits),
    rules: (program, load) => sandboxRules(rules, program, load),
    behind() {
      let spent = 0;
      const charge = (ms: number) => {
        spent += ms;
      };
      return { run: (p, a, l) => run(p, a, l, charge), spent: () => spent };
    },
    stats: () => ({ ...worker.stats(), waiting: waiting.size }),
    close() {
      closed = true;
      for (const leave of [...waiting]) leave();
      worker.close();
    },
  };
  return rules;
}

/** Stands in for a worker with an executor in this thread, for tests and local development. */
export const inProcess = (executor: Executor): WorkerHandle => ({
  run: async (program, args, limits) => {
    try {
      return await executor.run(program, args, limits);
    } catch (e) {
      if (e instanceof ExecError) throw new SandboxError(e.kind as SandboxError['kind'], e.message);
      throw e;
    }
  },
  fold: () => Promise.reject(new Error('Rules run one call at a time')),
  kill() {},
});
