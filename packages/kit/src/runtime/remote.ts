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
  ready.catch(() => undefined);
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
  /** Rejects every pending call. */
  abort(reason: string): void;
}

/** Host side. */
export function remoteExecutor(port: Port): RemoteExecutor {
  let next = 0;
  const pending = new Map<number, { ok: (v: unknown) => void; no: (e: Error) => void }>();
  port.listen(({ id, value, error }) => {
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    if (error) p.no(new ExecError(error.kind, error.message));
    else p.ok(value);
  });
  return {
    run: (program, args, limits) =>
      new Promise((ok, no) => {
        const id = next++;
        pending.set(id, { ok, no });
        port.post({ id, program, args, limits });
      }),
    abort(reason) {
      for (const p of pending.values()) p.no(new ExecError('engine', reason));
      pending.clear();
    },
  };
}
