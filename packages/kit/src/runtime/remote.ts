// Carries executor calls across a message port, so rules run off the main
// thread in both the browser and the server.
import type { Executor } from './rules';

export interface Port {
  post(message: any): void;
  listen(handler: (message: any) => void): void;
}

export class ExecError extends Error {
  readonly kind: string;
  constructor(kind: string, message: string) {
    super(message);
    this.name = 'ExecError';
    this.kind = kind;
  }
}

/** Worker side. */
export function serveExecutor(port: Port, executor: Executor | Promise<Executor>): void {
  const ready = Promise.resolve(executor);
  // A worker that failed to load is ready too: its calls fail at once.
  const announce = () => port.post({ ready: true });
  ready.then(announce, announce);
  port.listen(async ({ id, program, args, limits }) => {
    try {
      port.post({ id, value: await (await ready).run(program, args, limits) });
    } catch (e) {
      const err = e as { kind?: string; message?: string };
      port.post({ id, error: { kind: err.kind ?? 'engine', message: err.message ?? 'Failed' } });
    }
  });
}

export interface RemoteExecutor extends Executor {
  run(program: string, args: readonly unknown[], limits?: { ticks?: number }): Promise<unknown>;
  /** Settles once the worker has loaded. */
  ready?: Promise<void>;
  /** Rejects every pending and later call. */
  abort(reason: string): void;
}

/** Host side. */
export function remoteExecutor(port: Port): RemoteExecutor {
  let next = 0;
  let aborted: string | undefined;
  const pending = new Map<number, { ok: (v: unknown) => void; no: (e: Error) => void }>();
  let loaded = () => {};
  const ready = new Promise<void>((ok) => {
    loaded = ok;
  });
  port.listen(({ id, value, error, ready: isReady }) => {
    loaded();
    if (isReady) return;
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    if (error) p.no(new ExecError(error.kind, error.message));
    else p.ok(value);
  });
  return {
    ready,
    run: (program, args, limits) =>
      new Promise((ok, no) => {
        if (aborted !== undefined) return no(new ExecError('engine', aborted));
        const id = next++;
        pending.set(id, { ok, no });
        port.post({ id, program, args, limits });
      }),
    abort(reason) {
      aborted ??= reason;
      loaded();
      for (const p of pending.values()) p.no(new ExecError('engine', reason));
      pending.clear();
    },
  };
}

export interface WorkerHandle extends RemoteExecutor {
  kill(): void;
}

export interface SupervisedExecutor extends Executor {
  run(program: string, args: readonly unknown[], limits?: { ticks?: number }): Promise<unknown>;
  /** Whether a worker is alive. */
  readonly alive: boolean;
  /** Stops the worker. The next call starts another. */
  stop(reason?: string): void;
}

/**
 * Runs calls one at a time on a single worker, started when needed. A worker
 * that takes longer than `killMs` on a call, or fails as an engine, is killed
 * and replaced on the next call. With `startMs`, loading the worker gets that
 * long of its own.
 */
export function superviseWorker(
  spawn: () => WorkerHandle,
  { killMs, startMs }: { killMs: number; startMs?: number },
): SupervisedExecutor {
  let worker: WorkerHandle | null = null;
  let tail: Promise<unknown> | null = null;

  const drop = () => {
    worker?.kill();
    worker = null;
  };
  const within = async <T>(w: WorkerHandle, ms: number, work: Promise<T>): Promise<T> => {
    const timer = setTimeout(() => {
      w.abort('The rules took too long');
      if (worker === w) drop();
    }, ms);
    try {
      return await work;
    } finally {
      clearTimeout(timer);
    }
  };

  const runOne = async (program: string, args: readonly unknown[], limits?: { ticks?: number }) => {
    worker ??= spawn();
    const w = worker;
    try {
      if (startMs !== undefined && w.ready) {
        await within(w, startMs, w.ready);
      }
      return await within(w, killMs, w.run(program, args, limits));
    } catch (e) {
      if ((e as ExecError).kind === 'engine' && worker === w) drop();
      throw e;
    }
  };

  return {
    run(program, args, limits) {
      const next = () => runOne(program, args, limits);
      const out = tail ? tail.then(next) : next();
      const done: Promise<unknown> = out
        .catch(() => undefined)
        .then(() => {
          if (tail === done) tail = null;
        });
      tail = done;
      return out;
    },
    get alive() {
      return worker !== null;
    },
    stop(reason) {
      if (reason !== undefined) worker?.abort(reason);
      drop();
    },
  };
}
