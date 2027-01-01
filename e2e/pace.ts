import type { FrameLocator } from '@playwright/test';

/**
 * Milliseconds between moves when playing out a whole game. The host drops
 * whatever a frame sends past 60 messages a second, and sounds take up to 15.
 */
const GAP = 50;

/** Runs inside the frame and hands `play` a `pace` to await between moves. */
function paced(
  play: (pace: () => Promise<void>, arg: unknown) => Promise<unknown>,
  arg: unknown,
  gap: number,
) {
  let last = -Infinity;
  const pace = async () => {
    const wait = last + gap - performance.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last = performance.now();
  };
  return play(pace, arg);
}

/**
 * Runs `play` inside the game's frame. Await `pace` before each move so that
 * a long run of moves stays under the frame's message limit. Like any
 * function given to `evaluate`, `play` can't use variables from outside it.
 */
export function playPaced<A = undefined, R = void>(
  game: FrameLocator,
  play: (pace: () => Promise<void>, arg: A) => Promise<R>,
  arg?: A,
): Promise<R> {
  // Frames forbid eval, so both functions travel as one source.
  const run = new Function('_', 'a', `return (${paced})(${play}, a, ${GAP});`) as (
    _: Element,
    a: unknown,
  ) => Promise<unknown>;
  return game.locator('body').evaluate(run, arg) as Promise<R>;
}
