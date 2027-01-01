// Follows one match for whatever counts plays.
import { ExecError, type LocalHost, type MatchHost, type RunHost } from 'zolvery/runtime';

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
