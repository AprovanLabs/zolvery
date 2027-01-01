import type { Game } from '../api';
import { createGuest } from './engine';
import { attachedData, type Executor, loaderOf, type Rules, sandboxRules } from './rules';

const END = ';globalThis.__run;';
const clone = (v: unknown) => JSON.parse(JSON.stringify(v));

/** A game's rules behind an executor in this realm that runs batch wrappers too. */
export function nativeRules(
  game: Game,
  around: (args: readonly unknown[], batched: boolean) => void = () => {},
): { rules: Rules; plain: Rules; runs: () => number } {
  const files = game.data !== undefined ? attachedData(game) : {};
  const keys = Object.keys(files).sort();
  let runs = 0;
  type Wrap = (g: unknown) => (...args: unknown[]) => unknown;
  let wrap: Wrap | undefined;
  const executor: Executor = {
    run(program, args) {
      runs++;
      const tail = program.slice(END.length);
      around(args, !!tail);
      // A fresh guest for each run, as in the sandbox.
      const guest = createGuest(game, keys);
      if (!tail) return clone(guest(args[0] as any, clone(args[1])));
      wrap ??= new Function('globalThis', `return ${tail.slice(1, -1)}`) as Wrap;
      return clone(wrap!({ __run: guest })(...clone(args)));
    },
  };
  const rules = sandboxRules(executor, END, loaderOf(files));
  return { rules, plain: { call: (op, input) => rules.call(op, input) }, runs: () => runs };
}
