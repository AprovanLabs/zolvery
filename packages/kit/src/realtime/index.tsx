import { createContext, useContext, useEffect, useReducer, useRef } from 'react';
import type { Game, Json } from '../api';
import { Button } from '../ui';
import type { Run, RunPhase } from './run';

export type { RunPhase };

/** Calls `step` for each whole interval in the time passed. Returns the leftover fraction. */
function clock(rate: number, step: () => void, frame?: (alpha: number) => void) {
  const interval = 1000 / rate;
  let last = performance.now();
  let owed = 0;
  let id = requestAnimationFrame(function tick(now) {
    id = requestAnimationFrame(tick);
    owed = Math.min(owed + Math.max(0, now - last), 250);
    last = now;
    while (owed >= interval) {
      owed -= interval;
      step();
    }
    frame?.(owed / interval);
  });
  return () => cancelAnimationFrame(id);
}

/**
 * Calls `step` at a fixed `rate` per second while `running`. `step` receives
 * the index of the step. Stalls are capped so a hidden tab doesn't burst.
 */
export function useLoop(step: (index: number) => void, { rate = 60, running = true } = {}) {
  const latest = useRef(step);
  latest.current = step;
  const index = useRef(0);
  useEffect(() => {
    if (!running) return;
    return clock(rate, () => latest.current(index.current++));
  }, [rate, running]);
}

export const RunContext = createContext<Run | null>(null);

type StateOf<G> = G extends Game<infer S, any, any, any> ? S : never;
type InputOf<G> = G extends Game
  ? NonNullable<G['realtime']>['tick'] extends (s: any, i: (infer I)[], c: any) => any
    ? I
    : Json
  : Json;

export interface RealtimeOptions<S> {
  /** The simulation advances while true. The first step starts the run. Defaults to true. */
  running?: boolean;
  /** Called after every step with the new state. Don't change it. */
  onStep?: (state: S, step: number) => void;
  /**
   * Called every animation frame while running, for drawing on a canvas.
   * `alpha` runs from 0 to 1 between steps. With it, React renders only when
   * the phase changes, unless `render` is true.
   */
  onFrame?: (state: S, alpha: number) => void;
  /** Whether React renders after steps. */
  render?: boolean;
  /** Milliseconds to wait after the last step before handing in the run. */
  holdMs?: number;
}

export interface RealtimeRun<S, I> {
  /** The simulated state. Read it; change it only through inputs. */
  state: S;
  step: number;
  rate: number;
  phase: RunPhase;
  /** True once the last step has run. */
  over: boolean;
  /** Records an input for the next step. Inputs are small JSON values. */
  input: (input: I) => boolean;
}

/** Runs this game's `realtime` simulation on the device and hands in the inputs at the end. */
export function useRealtime<G extends Game>(
  options: RealtimeOptions<StateOf<G>> = {},
): RealtimeRun<StateOf<G>, InputOf<G>> {
  const run = useContext(RunContext);
  if (!run) throw new Error('useRealtime works only in the view of a real-time game');
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const latest = useRef(options);
  latest.current = options;
  const { running = true } = options;
  const live = run.phase === 'ready' || run.phase === 'playing';

  useEffect(() => run.subscribe(refresh), [run]);
  useEffect(() => {
    if (!running || !live) return;
    let moved = false;
    return clock(
      run.rate,
      () => {
        if (!run.tick()) return;
        moved = true;
        latest.current.onStep?.(run.state, run.step);
        if (run.phase === 'saving') {
          const hold = latest.current.holdMs ?? 0;
          if (hold > 0) setTimeout(() => void run.save(), Math.min(hold, 3000));
          else void run.save();
        }
      },
      (alpha) => {
        const { onFrame, render = !onFrame } = latest.current;
        onFrame?.(run.state, alpha);
        if (moved && render) refresh();
        moved = false;
      },
    );
  }, [run, running, live]);

  const { phase } = run;
  return {
    state: run.state,
    step: run.step,
    rate: run.rate,
    phase,
    over: !live,
    input: (input) => run.input(input as Json),
  };
}

/** What every real-time game shows while its run is saved. */
export function RunStatus({ run }: { run: Run }) {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => run.subscribe(refresh), [run]);
  if (run.phase === 'failed')
    return (
      <div className="z-run" role="alert">
        <span>{run.problem}</span>
        <Button primary onClick={() => void run.save()}>
          Try again
        </Button>
      </div>
    );
  if (run.phase === 'closed')
    return (
      <p className="z-run" role="status">
        This run isn't open to play.
      </p>
    );
  return null;
}
