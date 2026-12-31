// Recorded inputs of a real-time run, and how they are replayed.
// Shared by the view, the device's host, and the server. No Date.
import type { Json, Strength } from '../api';
import { check, copy, isInt, isObject } from '../runtime/check';
import type { Match } from '../runtime/protocol';
import type { Rules } from '../runtime/rules';

export const REPLAY = {
  /** Fastest simulation, in steps per second. */
  rate: 60,
  /** Longest run, in steps: five minutes at the fastest rate. */
  steps: 18_000,
  /** Steps replayed in one rules call. State is copied at each boundary. */
  chunk: 600,
  /** Inputs in one run and in one step. */
  inputs: 3000,
  perStep: 4,
  /** Characters of JSON in one input and in a whole tape. */
  inputChars: 64,
  tapeChars: 48 * 1024,
  /** Characters of JSON in state, which travels with every chunk. */
  stateChars: 64 * 1024,
  /** Characters of a tape in one message from the view. */
  partChars: 6000,
} as const;

/** Inputs by the step they apply to, counted from the start of the tape. */
export interface Tape {
  steps: number;
  inputs: [step: number, input: Json][];
}

/** What a device needs to simulate a run itself. */
export interface RunStart {
  seed: string;
  cursor: number;
  step: number;
  content: Json;
  /** Asks the view to play a sample run by itself. See `sampleHost`. */
  sample?: true;
  /** In a match for several seats, the strength of each computer seat. */
  bots?: (Strength | null)[];
  /** Present when the match is played across devices, which tell the view the rest. */
  link?: true;
}

export const startOf = ({ seed, cursor, step, content, seats }: Match): RunStart => ({
  seed,
  cursor,
  step,
  content,
  ...(seats.length > 1 && { bots: seats.map((s) => s.bot) }),
});

export const checkInput = (input: unknown): Json => copy(input, 'An input', REPLAY.inputChars);

/** Validates a tape from a device. */
export function checkTape(value: unknown, max: number = REPLAY.steps): Tape {
  check(isObject(value), 'Send the inputs of the run');
  const { steps, inputs } = value;
  check(isInt(steps, 1, Math.min(max, REPLAY.steps)), 'This run has an invalid length');
  check(Array.isArray(inputs) && inputs.length <= REPLAY.inputs, 'This run has too many inputs');
  let last = 0;
  let same = 0;
  const out: Tape = {
    steps,
    inputs: inputs.map((e: unknown) => {
      check(Array.isArray(e) && e.length === 2, 'Each input is [step, input]');
      const [at, input] = e as [unknown, unknown];
      check(isInt(at, last, steps - 1), 'Inputs must be in order');
      same = at === last ? same + 1 : 1;
      last = at;
      check(same <= REPLAY.perStep, 'Too many inputs at once');
      return [at, checkInput(input)];
    }),
  };
  check(JSON.stringify(out).length <= REPLAY.tapeChars, 'This run has too many inputs');
  return out;
}

/** The inputs of `count` steps from `from`, one list per step. */
export function expand(tape: Tape, from = 0, count = tape.steps - from): Json[][] {
  const out: Json[][] = Array.from({ length: count }, () => []);
  for (const [at, input] of tape.inputs) {
    if (at >= from + count) break;
    if (at >= from) out[at - from].push(input);
  }
  return out;
}

/**
 * Replays a tape in chunks, so each rules call stays short. Stops when the
 * run ends. `between` runs before each chunk after the first.
 */
export async function replayTape(
  rules: Rules,
  match: Match,
  tape: Tape,
  between?: (sofar: Match) => void | Promise<void>,
): Promise<Match> {
  let m = match;
  for (let at = 0; at < tape.steps && !m.result; ) {
    if (at > 0) await between?.(m);
    const count = Math.min(tape.steps - at, REPLAY.chunk - (m.step % REPLAY.chunk));
    m = await rules.call('advance', { match: m, inputs: expand(tape, at, count) });
    at += count;
  }
  return m;
}

/** The strength of every seat in a sample run for several seats. */
export const sparring = (seats: number, strength: Strength = 'medium'): Strength[] =>
  Array.from({ length: seats }, () => strength);

/** Replays a sample run for several seats, in which bots play every seat. */
export async function replayBots(
  rules: Rules,
  match: Match,
  steps: number,
  bots: (Strength | null)[],
  chunk: number,
  each?: (sofar: Match) => void,
): Promise<Match> {
  let m = match;
  for (let at = 0; at < steps && !m.result; at += chunk) {
    const count = Math.min(chunk, steps - at);
    m = await rules.call('advance', {
      match: m,
      inputs: Array.from({ length: count }, () => []),
      bots,
    });
    each?.(m);
  }
  return m;
}

/** Simulated length of a run in milliseconds. */
export const runMs = (steps: number, rate: number) => Math.round((steps * 1000) / rate);
