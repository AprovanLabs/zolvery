// The fixed-step loop. The sandbox and the view both run this code.
import type { Context, Game, Json, Random, Result, SetupContext } from '../api';
import { type ChanceStream, chance } from '../runtime/chance';
import { check, checkResult, copy } from '../runtime/check';
import { checkInput, REPLAY, type RunStart, type Tape } from './tape';

// Rules get the stream without its cursor.
export const hide = ({ next, int, die, pick, shuffle }: ChanceStream): Random => ({
  next,
  int,
  die,
  pick,
  shuffle,
});

export interface Sim {
  state: any;
  step: number;
  /** Set once the run is over. */
  result: Result | null;
  readonly cursor: number;
  tick(inputs: Json[]): void;
  /** Copies state and context as passing between rules calls does. */
  settle(): void;
}

export const contextOf = (
  m: {
    seats: unknown[];
    settings: Context['settings'];
    day: string;
    daily?: boolean;
  },
  content: Json,
): Context => ({
  seats: m.seats.length,
  settings: m.settings,
  day: m.day,
  daily: m.daily === true,
  content,
});

/** A run in progress. A run that reaches `maxSteps` ends without a winner. */
export function simulate(game: Game, base: Context, start: RunStart, state: unknown): Sim {
  const rt = game.realtime;
  check(rt, 'This game is not real time');
  const random = chance(start.seed, start.cursor);
  const ctx: SetupContext & { step: number } = { ...base, random: hide(random), step: 0 };
  const sim: Sim = {
    state,
    step: start.step,
    result: null,
    get cursor() {
      return random.cursor;
    },
    tick(inputs) {
      ctx.step = sim.step;
      const out = rt.tick(sim.state, inputs, ctx);
      if (out !== undefined) sim.state = out;
      sim.step++;
      const end = game.end?.(sim.state);
      if (end != null) sim.result = checkResult(end, base.seats);
      else if (sim.step >= rt.maxSteps) sim.result = { winners: [], label: "Time's up" };
    },
    settle() {
      sim.state = copy(sim.state, 'State', REPLAY.stateChars);
      Object.assign(ctx, copy(base, 'Context'));
    },
  };
  return sim;
}

export interface Recorder {
  readonly sim: Sim;
  /** Queues an input for the next step. False when the run can't take more. */
  input(input: Json): boolean;
  /** Advances one step with the queued inputs. */
  tick(): void;
  tape(): Tape;
}

/** Simulates on the device and records what the player did. */
export function record(game: Game, base: Context, start: RunStart, state: unknown): Recorder {
  const sim = simulate(game, copy(base, 'Context'), start, copy(state, 'State'));
  const inputs: Tape['inputs'] = [];
  let queued: Json[] = [];
  let chars = 40;
  return {
    sim,
    input(input) {
      if (
        sim.result ||
        queued.length >= REPLAY.perStep ||
        inputs.length + queued.length >= REPLAY.inputs
      )
        return false;
      const v = checkInput(input);
      const size = JSON.stringify(v).length + 10;
      if (chars + size > REPLAY.tapeChars) return false;
      chars += size;
      queued.push(v);
      return true;
    },
    tick() {
      if (sim.result) return;
      for (const v of queued) inputs.push([sim.step - start.step, v]);
      const now = queued.map((v) => checkInput(v));
      queued = [];
      sim.tick(now);
      // The server copies state between chunks, so the device does too.
      if (sim.step % REPLAY.chunk === 0 || sim.result) sim.settle();
    },
    tape: () => ({ steps: sim.step - start.step, inputs: inputs.slice() }),
  };
}
