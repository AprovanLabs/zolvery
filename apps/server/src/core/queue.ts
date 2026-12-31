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

export type { WorkerHandle };

/** Runs rules one at a time behind a bounded queue. Failures are `ExecError`s. */
export interface RulesQueue extends Executor {
  run(program: string, args: readonly unknown[], limits?: { ticks?: number }): Promise<unknown>;
  rules(program: string, load?: LoadData): Rules;
  stats: SupervisedWorker['stats'];
  close(): void;
}

type Options = Pick<WorkerOptions, 'queue' | 'waitMs' | 'timeoutMs' | 'idleMs'>;

export function createRulesQueue(spawn: () => WorkerHandle, o: Options = BUDGET.rules): RulesQueue {
  const { queue, waitMs, timeoutMs, idleMs } = o;
  const worker = createWorker(spawn, { queue, waitMs, timeoutMs, idleMs });
  const rules: RulesQueue = {
    run: (program, args, limits) =>
      worker.run(program, args, limits).catch((e) => {
        throw isSandboxError(e) ? new ExecError(e.kind, e.message) : e;
      }),
    rules: (program, load) => sandboxRules(rules, program, load),
    stats: worker.stats,
    close: worker.close,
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
