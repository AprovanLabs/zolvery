import {
  ExecError,
  type Executor,
  type Rules,
  sandboxRules,
  superviseWorker,
  type WorkerHandle,
} from 'zolvery/runtime';
import { BUDGET } from './config';

export type { WorkerHandle };

/** Runs rules one at a time behind a bounded queue. */
export interface RulesQueue extends Executor {
  run(program: string, args: readonly unknown[], limits?: { ticks?: number }): Promise<unknown>;
  rules(program: string): Rules;
  stats(): { waiting: number; busy: boolean };
  close(): void;
}

type Options = Pick<typeof BUDGET.rules, 'queue' | 'waitMs' | 'killMs' | 'idleMs'>;

export function createRulesQueue(spawn: () => WorkerHandle, o: Options = BUDGET.rules): RulesQueue {
  interface Job {
    program: string;
    args: readonly unknown[];
    limits?: { ticks?: number };
    at: number;
    ok: (v: unknown) => void;
    no: (e: Error) => void;
  }
  const jobs: Job[] = [];
  const worker = superviseWorker(spawn, { killMs: o.killMs });
  let busy = false;
  let closed = false;
  let idle: NodeJS.Timeout | undefined;

  const drop = () => worker.stop();

  const next = async () => {
    if (busy) return;
    clearTimeout(idle);
    const job = jobs.shift();
    if (!job) {
      if (worker.alive) idle = setTimeout(drop, o.idleMs).unref();
      return;
    }
    if (Date.now() - job.at > o.waitMs) {
      job.no(new ExecError('busy', 'The server is busy'));
      return void next();
    }
    busy = true;
    try {
      job.ok(await worker.run(job.program, job.args, job.limits));
    } catch (e) {
      job.no(e as Error);
    } finally {
      busy = false;
      void next();
    }
  };

  const queue: RulesQueue = {
    run: (program, args, limits) =>
      new Promise((ok, no) => {
        if (closed || jobs.length >= o.queue)
          return no(new ExecError('busy', 'The server is busy'));
        jobs.push({ program, args, limits, at: Date.now(), ok, no });
        void next();
      }),
    rules: (program) => sandboxRules(queue, program),
    stats: () => ({ waiting: jobs.length, busy }),
    close() {
      closed = true;
      clearTimeout(idle);
      for (const j of jobs.splice(0)) j.no(new ExecError('busy', 'The server is stopping'));
      worker.stop('The server is stopping');
    },
  };
  return queue;
}
