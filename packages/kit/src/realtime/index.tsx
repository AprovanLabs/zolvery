import { createContext, useContext, useEffect, useReducer, useRef } from 'react';
import type { Game, Json } from '../api';
import { Button } from '../ui';
import { sound } from '../view/sound';
import { type Glide, glider } from './glide';
import type { RunHold } from './net';
import type { Run, RunPhase } from './run';
import { type Heard, listener, type StepLoops, type StepSounds } from './sounds';

export { jolt } from './sounds';
export type { Glide, Heard, RunHold, RunPhase, StepLoops, StepSounds };

/** Calls `step` for each whole interval in the time passed. Returns the leftover fraction. */
function clock(
  rate: number,
  step: () => void,
  frame?: (alpha: number) => void,
  pace?: () => number,
) {
  const interval = 1000 / rate;
  let last = performance.now();
  let owed = 0;
  let id = requestAnimationFrame(function tick(now) {
    id = requestAnimationFrame(tick);
    owed = Math.min(owed + Math.max(0, now - last) * (pace ? pace() : 1), 250);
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
  /**
   * The simulation advances while true. The first step starts the run.
   * Defaults to true. Matches across devices ignore it.
   */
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
  /**
   * Draws these numbers smoothly between steps and across corrections from
   * other devices. `state` is then a copy made for drawing every frame.
   */
  glide?: Glide;
  /** Sounds for what one step changed: `{ good: (was, now) => now.score > was.score }`. */
  sounds?: StepSounds<S>;
  /** Loops that go on while something moves: `{ rolling: (s) => s.speed / 500 }`. */
  loops?: StepLoops<S>;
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
  /** What holds up a match for several seats. `Playfield` shows it. */
  hold: RunHold | null;
  /** Starts a match for several seats on this device. */
  start: () => void;
  /** Whether a match for several seats is played across devices. */
  online: boolean;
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
  const many = run.many;
  const running = (options.running ?? true) || !!many?.linked;
  const live = run.phase === 'ready' || run.phase === 'playing';
  const smooth = useRef<ReturnType<typeof glider> | null>(null);
  const drawn = useRef<any>(null);
  if (options.glide && !smooth.current) smooth.current = glider(options.glide);
  many?.delay(options.holdMs ?? 0);

  useEffect(() => run.subscribe(refresh), [run]);
  useEffect(() => {
    if (!running || !live) return;
    let moved = false;
    let fixed = many?.fixed ?? 0;
    const g = smooth.current;
    g?.reset();
    g?.step(run.state);
    const ear = latest.current.sounds || latest.current.loops ? listener<any>(run.rate) : null;
    ear?.prepare(latest.current.sounds, latest.current.loops);
    ear?.reset(run.state);
    const settle = () => {
      if (!many || many.fixed === fixed) return;
      fixed = many.fixed;
      g?.correct(run.state);
      ear?.reset(run.state, true);
      moved = true;
    };
    const stop = clock(
      run.rate,
      () => {
        many?.pump();
        settle();
        if (!run.tick()) return;
        g?.step(run.state);
        ear?.step(run.state, latest.current.sounds, latest.current.loops);
        moved = true;
        latest.current.onStep?.(run.state, run.step);
        if (run.phase === 'saving' && !many) {
          const hold = latest.current.holdMs ?? 0;
          if (hold > 0) setTimeout(() => void run.save(), Math.min(hold, 3000));
          else void run.save();
        }
      },
      (alpha) => {
        const { onFrame, render = !onFrame } = latest.current;
        settle();
        const going = !many?.hold && (run.phase === 'playing' || run.phase === 'ready');
        if (ear && !going) ear.hush();
        if (g) {
          if (going && run.phase === 'playing') {
            drawn.current = g.draw(run.state, alpha, performance.now());
            moved = true;
          } else {
            if (drawn.current) moved = true;
            drawn.current = null;
            g.reset();
            g.step(run.state);
          }
        }
        onFrame?.(drawn.current ?? run.state, alpha);
        if (moved && render) refresh();
        moved = false;
      },
      many ? () => many.pace() : undefined,
    );
    return () => {
      stop();
      ear?.hush();
    };
  }, [run, running, live]);

  const { phase } = run;
  return {
    state: (live && drawn.current) || run.state,
    step: run.step,
    rate: run.rate,
    phase,
    over: !live,
    input: (input) => run.input(input as Json),
    hold: many?.hold ?? null,
    start: () => many?.go(),
    online: !!many?.linked,
  };
}

/** What every real-time game shows while its run is saved. */
export function RunStatus({ run }: { run: Run }) {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => run.subscribe(refresh), [run]);
  useEffect(() => {
    const many = run.many;
    if (!many) return;
    const off = many.attach();
    // Frames stop in a hidden tab, and a game may pause its own loop.
    const timer = setInterval(() => many.pump(), 100);
    const sight = () => document.hidden && many.hide();
    document.addEventListener('visibilitychange', sight);
    return () => {
      off();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', sight);
    };
  }, [run]);
  const hold = run.many?.hold;
  const count = hold?.kind === 'count' ? hold.count : 0;
  const counted = useRef(0);
  useEffect(() => {
    if (count === counted.current) return;
    if (count > 0) sound('tick');
    else if (!run.many?.hold) sound('go');
    counted.current = count;
  }, [count]);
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
