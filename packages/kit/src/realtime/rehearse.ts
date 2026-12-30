// Records a sample run, for checking a real-time game when it is published.
import type { Context, Game } from '../api';
import { chance, Stream } from '../runtime/chance';
import { hide, record } from './sim';
import { REPLAY, type RunStart } from './tape';
import { markOf, type Trace } from './trace';

/** Plays with `realtime.sample`, or with no inputs, for up to `steps` steps. */
export function rehearse(
  game: Game,
  base: Context,
  start: RunStart,
  state: unknown,
  steps: number = REPLAY.steps,
): Trace {
  const rec = record(game, base, start, state);
  const { sim } = rec;
  const marks: string[] = [];
  const { sample } = game.realtime!;
  let random = hide(chance(start.seed, 0, Stream.bot, sim.step));
  while (!sim.result && sim.step - start.step < steps) {
    const input = sample?.(sim.state, { ...base, random, step: sim.step });
    if (input != null) rec.input(input);
    rec.tick();
    if (sim.result || sim.step % REPLAY.chunk === 0) {
      marks.push(markOf(sim));
      random = hide(chance(start.seed, 0, Stream.bot, sim.step));
    }
  }
  return { ...rec.tape(), marks };
}
