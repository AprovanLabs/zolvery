import {
  ExecError,
  type Executor,
  type RemoteExecutor,
  type Rules,
  sandboxRules,
} from 'zolvery/runtime';
import { BUDGET } from './config';

export interface WorkerHandle extends RemoteExecutor {
  kill(): void;
}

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
  let worker: WorkerHandle | null = null;
  let busy = false;
  let closed = false;
  let idle: NodeJS.Timeout | undefined;

  const drop = () => {
    worker?.kill();
    worker = null;
  };

  const next = async () => {
    if (busy) return;
    clearTimeout(idle);
    const job = jobs.shift();
    if (!job) {
      if (worker) idle = setTimeout(drop, o.idleMs).unref();
      return;
    }
    if (Date.now() - job.at > o.waitMs) {
      job.no(new ExecError('busy', 'The server is busy'));
      return void next();
    }
    busy = true;
    worker ??= spawn();
    const w = worker;
    const timer = setTimeout(() => {
      w.abort('The rules took too long');
      drop();
    }, o.killMs);
    try {
      job.ok(await w.run(job.program, job.args, job.limits));
    } catch (e) {
      if ((e as ExecError).kind === 'engine' && worker === w) drop();
      job.no(e as Error);
    } finally {
      clearTimeout(timer);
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
      worker?.abort('The server is stopping');
      drop();
    },
  };
  return queue;
}
