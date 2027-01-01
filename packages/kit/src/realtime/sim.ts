// The fixed-step loop. The sandbox and the view both run this code.
import type {
  Context,
  Game,
  Json,
  Random,
  Result,
  Seat,
  SetupContext,
  Strength,
  TickBotContext,
} from '../api';
import { type ChanceStream, chance, Stream } from '../runtime/chance';
import { check, checkResult, copy } from '../runtime/check';
import { VERSUS } from './link';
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
      const coop = game.coop === true;
      if (end != null) sim.result = checkResult(end, base.seats, coop);
      else if (sim.step >= rt.maxSteps)
        sim.result = checkResult({ winners: [], label: "Time's up" }, base.seats, coop);
    },
    settle() {
      sim.state = copy(sim.state, 'State', base.seats > 1 ? VERSUS.stateChars : REPLAY.stateChars);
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

/** Validates an input one seat of several holds. */
export const checkHeld = (input: unknown): Json =>
  copy(input ?? null, 'An input', VERSUS.inputChars);

export interface Versus {
  readonly sim: Sim;
  /** The input each seat holds. */
  held: Json[];
  /** The strength of each seat a bot plays now. */
  bots: (Strength | null)[];
  /** Advances one step, letting bots choose first. */
  tick(): void;
}

/**
 * A match several seats play at once. A bot's chance depends only on the step
 * and the seat, so a device that predicts the match predicts its bots too.
 */
export function versus(
  game: Game,
  base: Context,
  start: RunStart,
  state: unknown,
  bots: (Strength | null)[] = start.bots ?? [],
): Versus {
  const sim = simulate(game, base, start, state);
  const think = game.realtime!.bot;
  const n = base.seats;
  let random: Random | null = null;
  let at: Seat = 0;
  const draw = () => (random ??= hide(chance(start.seed, 0, Stream.bot, sim.step * 16 + at)));
  const ctx: TickBotContext = {
    ...base,
    step: 0,
    seat: 0,
    strength: 'medium',
    random: {
      next: () => draw().next(),
      int: (a, b) => draw().int(a, b),
      die: (s) => draw().die(s),
      pick: (items) => draw().pick(items),
      shuffle: (items) => draw().shuffle(items),
    },
  };
  const v: Versus = {
    sim,
    held: Array.from({ length: n }, () => null),
    bots: Array.from({ length: n }, (_, i) => bots[i] ?? null),
    tick() {
      if (sim.result) return;
      if (think)
        for (let i = 0; i < n; i++) {
          const strength = v.bots[i];
          if (!strength) continue;
          random = null;
          at = i;
          ctx.step = sim.step;
          ctx.seat = i;
          ctx.strength = strength;
          const input = think(sim.state, ctx);
          if (input != null) v.held[i] = checkHeld(input);
        }
      sim.tick(v.held.slice());
    },
  };
  return v;
}
