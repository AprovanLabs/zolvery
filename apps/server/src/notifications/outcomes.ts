// Counts of what became of registrations and notifications, written to the log now and then.
import { HttpError } from '../core/http';

/** Why a registration was refused. */
export type Refusal =
  | 'signed_out'
  | 'forbidden'
  | 'limited'
  | 'client_limited'
  | 'body'
  | 'transport'
  | 'service'
  | 'device'
  | 'full'
  | 'error';

/** A refused registration, with the reason the log counts it under. */
export class Refused extends HttpError {
  constructor(
    readonly why: Refusal,
    status: number,
    message: string,
  ) {
    super(status, message);
  }
}

/** The reason for `e`, or `otherwise` when `e` is a refusal that names none. */
export function refusalOf(e: unknown, otherwise: Refusal): Refusal {
  if (e instanceof Refused) return e.why;
  if (!(e instanceof HttpError)) return 'error';
  if (e.status === 401) return 'signed_out';
  if (e.status === 403) return 'forbidden';
  return otherwise;
}

/**
 * Counts outcomes by name and writes them as one line `everyMs` after the
 * first. Names must come from a fixed set and never hold anything a client sent.
 */
export function outcomes(everyMs: number, log: (line: string) => void = (l) => console.log(l)) {
  const counts = new Map<string, number>();
  let timer: NodeJS.Timeout | undefined;
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    if (!counts.size) return;
    const said = [...counts]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, n]) => `${k}=${n}`)
      .join(' ');
    counts.clear();
    log(`Notifications: ${said}`);
  };
  return {
    count(name: string) {
      counts.set(name, (counts.get(name) ?? 0) + 1);
      timer ??= setTimeout(flush, everyMs).unref();
    },
    flush,
  };
}
