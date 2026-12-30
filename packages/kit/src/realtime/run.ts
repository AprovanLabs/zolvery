// One real-time run inside a view: records inputs and hands them to the host.
import type { Game, Json, Observation, Outcome } from '../api';
import { BRIDGE_NAMESPACE, BRIDGE_RUN, sendTape } from '../runtime/bridge';
import { rehearse } from './rehearse';
import { contextOf, type Recorder, record } from './sim';

/**
 * `ready` before the first step, `playing`, then `saving` while the host
 * replays the run, `failed` when that can be retried, and `done`.
 * `closed` is a run that ended without a result.
 */
export type RunPhase = 'ready' | 'playing' | 'saving' | 'failed' | 'done' | 'closed';

export type RunCall = (args: object) => Promise<unknown>;

const callHost: RunCall = (args) =>
  (globalThis as { tools?: Record<string, Record<string, RunCall>> }).tools![BRIDGE_NAMESPACE][
    BRIDGE_RUN
  ](args);

export interface Run {
  readonly rate: number;
  readonly maxSteps: number;
  readonly phase: RunPhase;
  readonly state: any;
  readonly step: number;
  /** Why saving failed. */
  readonly problem: string;
  input(input: Json): boolean;
  /** Advances one step. Returns false when the run can't advance. */
  tick(): boolean;
  /** Hands in a finished run, or tries again. */
  save(): Promise<void>;
  subscribe(fn: () => void): () => void;
}

export function createRun(game: Game, seen: Observation, call: RunCall = callHost): Run {
  const rt = game.realtime;
  if (!rt) throw new Error('useRealtime needs a game with realtime');
  const rec: Recorder | null =
    seen.run && !seen.result && seen.me !== null
      ? record(game, contextOf(seen, seen.run.content), seen.run, seen.state)
      : null;
  let phase: RunPhase = rec ? 'ready' : seen.result ? 'done' : 'closed';
  let problem = '';
  let sending = false;
  const listeners = new Set<() => void>();
  const set = (next: RunPhase) => {
    phase = next;
    for (const l of listeners) l();
  };

  return {
    rate: rt.rate,
    maxSteps: rt.maxSteps,
    get phase() {
      return phase;
    },
    get state() {
      return rec ? rec.sim.state : seen.state;
    },
    get step() {
      return rec ? rec.sim.step : 0;
    },
    get problem() {
      return problem;
    },
    input: (input) => !!rec && (phase === 'ready' || phase === 'playing') && rec.input(input),
    tick() {
      if (!rec || rec.sim.result) return false;
      if (phase === 'ready') {
        // Losing this only leaves the run unmarked; the inputs still count.
        try {
          call({ begin: true }).catch(() => undefined);
        } catch {}
        set('playing');
      }
      rec.tick();
      if (rec.sim.result) set('saving');
      return true;
    },
    async save() {
      if (!rec?.sim.result || phase === 'done' || sending) return;
      sending = true;
      problem = '';
      set('saving');
      let out: Outcome;
      try {
        out = await sendTape(call, rec.tape());
      } catch {
        out = { ok: false, reason: "Your run couldn't be saved." };
      }
      sending = false;
      if (out?.ok) return set('done');
      problem = out?.reason || "Your run couldn't be saved.";
      set('failed');
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

/** Plays a sample run in the view and hands it to the host. */
export async function sendSample(game: Game, seen: Observation, call: RunCall = callHost) {
  const start = seen.run!;
  let trace: ReturnType<typeof rehearse>;
  try {
    trace = rehearse(game, contextOf(seen, start.content), start, seen.state);
  } catch (e) {
    await call({ failed: String((e as Error)?.message ?? e).slice(0, 300) });
    return;
  }
  await sendTape(call, trace);
}
