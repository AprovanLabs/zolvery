// The time one game's publish checks may spend.
import { ExecError, type Executor } from '../runtime/rules';

/** An executor that can tell how long its runs took, leaving out any wait for a turn. */
export interface Metered extends Executor {
  /** Milliseconds spent so far in this executor's runs. */
  spent?(): number;
}

/** Thrown when a game's own runs used up the time allowed. */
export class OutOfTime extends Error {}

/** How many times its budget a set of checks may last on the wall clock. */
const PATIENCE = 3;

/** Counts the time spent in the runs made through it. */
export interface Meter {
  /** Milliseconds spent so far. */
  now(): number;
  /**
   * The least one run of `program` on the meter's own executor took, which
   * estimates the cost of loading it. A game's summary is a smaller program
   * of its own, so each is counted apart.
   */
  least(program: string): number;
  /** Runs through `executor`, or the meter's own, and counts the time. */
  on(executor?: Metered): Executor;
  /** A budget of `ms` from now. */
  budget(ms: number): Budget;
}

export interface Budget {
  /** Milliseconds spent since this budget began. */
  used(): number;
  /**
   * Throws `OutOfTime` once the budget is spent. Throws an `ExecError` of kind
   * `busy` when waiting for other work took too long instead.
   */
  check(message: string): void;
}

/** `patience` is how many times its length a budget may last, waits included. */
export function createMeter(executor: Metered, patience = PATIENCE): Meter {
  let total = 0;
  const least = new Map<string, number>();
  const on = (e: Metered = executor): Executor => ({
    async run(program, args, limits) {
      const read = e.spent ? () => e.spent!() : () => performance.now();
      const began = read();
      try {
        return await e.run(program, args, limits);
      } finally {
        const took = read() - began;
        total += took;
        if (e === executor) least.set(program, Math.min(least.get(program) ?? Infinity, took));
      }
    },
  });
  return {
    now: () => total,
    least: (program) => least.get(program) ?? Infinity,
    on,
    budget(ms) {
      const from = total;
      const until = performance.now() + Math.max(0, ms) * patience;
      const used = () => total - from;
      return {
        used,
        check(message) {
          if (used() > ms) throw new OutOfTime(message);
          if (performance.now() > until) throw new ExecError('busy', 'The checks waited too long');
        },
      };
    },
  };
}
