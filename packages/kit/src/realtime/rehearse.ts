// Records a sample run, for checking a real-time game when it is published.
import type { Context, Game } from '../api';
import { chance, Stream } from '../runtime/chance';
import { VERSUS } from './link';
import { hide, record, versus } from './sim';
import { REPLAY, type RunStart, sparring } from './tape';
import { markOf, type Trace } from './trace';

/** Plays with `realtime.sample`, or with no inputs, for up to `steps` steps. */
export function rehearse(
  game: Game,
  base: Context,
  start: RunStart,
  state: unknown,
  steps: number = REPLAY.steps,
): Trace {
  if (base.seats > 1) return spar(game, base, start, state, Math.min(steps, VERSUS.sample));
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

/** Bots play every seat. The tape stays empty, since replaying it runs the same bots. */
function spar(game: Game, base: Context, start: RunStart, state: unknown, steps: number): Trace {
  const v = versus(game, base, start, JSON.parse(JSON.stringify(state)), sparring(base.seats));
  const { sim } = v;
  const marks: string[] = [];
  while (!sim.result && sim.step - start.step < steps) {
    v.tick();
    if (sim.result || (sim.step - start.step) % VERSUS.chunk === 0) {
      sim.settle();
      marks.push(markOf(sim));
    }
  }
  if (!sim.result && (sim.step - start.step) % VERSUS.chunk !== 0) {
    sim.settle();
    marks.push(markOf(sim));
  }
  return { steps: sim.step - start.step, inputs: [], marks };
}
