// Follows one match for whatever counts plays.
import {
  BRIDGE_MOVE,
  type BridgeCall,
  ExecError,
  type LocalHost,
  type MatchHost,
  type RunHost,
} from 'zolvery/runtime';
import type { Shared as SharedLink } from './host';

const NOISE = /took too long to start|The widget was closed|needs one person per device/;

/** Whether a failure says more about the connection or the device than about the game. */
export const noise = (error: Error) =>
  (error instanceof ExecError && (error.kind === 'busy' || error.kind === 'engine')) ||
  NOISE.test(error.message);

const moved = (host: MatchHost) => {
  const log = (host as Partial<LocalHost>).log;
  if (!log) return host.get().seq > 0;
  const seats = host.get().seats;
  return log.some((m) => seats[m.seat]?.local);
};

const runs = new WeakMap<MatchHost, { run: RunHost; starts: Set<() => void> }>();

/** Calls `fn` when a real-time run begins. Several followers share one wrapper. */
function onBegin(host: MatchHost, fn: () => void) {
  let shared = runs.get(host);
  if (!shared) {
    const run = host.run;
    if (!run) return () => {};
    const starts = new Set<() => void>();
    shared = { run, starts };
    runs.set(host, shared);
    host.run = {
      ...run,
      begin() {
        for (const f of starts) f();
        return run.begin();
      },
      finish: (tape, marks) => run.finish(tape, marks),
    };
  }
  const { run, starts } = shared;
  starts.add(fn);
  return () => {
    starts.delete(fn);
    if (starts.size) return;
    runs.delete(host);
    host.run = run;
  };
}

/**
 * Tells when a play starts, at the player's first move or the start of a
 * real-time run, and when it finishes. A match continued from before resumes.
 * Returns a function that stops following.
 */
export function followPlay(
  host: MatchHost,
  tell: (kind: 'start' | 'resume' | 'finish') => void,
): (() => void) | undefined {
  if (host.get().result) return undefined;
  let started = moved(host);
  if (started) tell('resume');
  let over = false;
  const start = () => {
    if (started) return;
    started = true;
    tell('start');
  };
  const unbegin = onBegin(host, start);
  const off = host.subscribe(() => {
    if (over) return;
    const done = !!host.get().result;
    if (done || moved(host)) start();
    if (done) {
      over = true;
      tell('finish');
    }
  });
  return () => {
    off();
    unbegin();
  };
}

/** Hears how long the parts of playing take. Times are milliseconds. */
export interface Pace {
  /**
   * A request to the API was answered. `status` is 0 when the server couldn't be reached.
   * `sent` and `got` are the bodies of the request and of its answer.
   */
  request(
    path: string,
    method: string,
    status: number,
    ms: number,
    sent?: unknown,
    got?: unknown,
  ): void;
  /** A move was answered. */
  move(ok: boolean, ms: number): void;
  /** The view of a match appeared. */
  shown(): void;
}
const paces = new Set<Pace>();
const every: Pace = {
  request: (...a) => {
    for (const p of paces) p.request(...a);
  },
  move: (ok, ms) => {
    for (const p of paces) p.move(ok, ms);
  },
  shown: () => {
    for (const p of paces) p.shown();
  },
};
/** Tells `p` how long things take until the returned function is called. */
export function onPace(p: Pace) {
  paces.add(p);
  return () => void paces.delete(p);
}
/** Everyone listening, or null while nobody does. */
export const pacing = () => (paces.size ? every : null);

/** Hears that a link was shared, and how. */
type Heard = (s: SharedLink, how: string) => void;
let shared: Heard | null = null;
export function onShared(fn: Heard | null) {
  shared = fn;
}
export const toldShared = (s: SharedLink, how: string) => shared?.(s, how);

/** Passes calls from a view to its match, telling `pacing()` how long moves take. */
export const timedMoves =
  (call: BridgeCall): BridgeCall =>
  (namespace, operation, args) => {
    const p = pacing();
    if (!p || operation !== BRIDGE_MOVE) return call(namespace, operation, args);
    const began = performance.now();
    const tell = (ok: boolean) => p.move(ok, performance.now() - began);
    return Promise.resolve(call(namespace, operation, args)).then(
      (out) => {
        tell((out as { ok?: boolean }).ok === true);
        return out;
      },
      (e) => {
        tell(false);
        throw e;
      },
    );
  };
