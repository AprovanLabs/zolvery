import type { Game, GameDef, Moves, Seat } from './api';

export type * from './api';

const REFUSAL = 'zolvery.refusal';

/**
 * Declares a game's rules. Export the result as `game` from `game.tsx`.
 * Players can read a game's source, so keep private data in uploaded daily content.
 */
export function defineGame<S, M extends Moves<S>>(
  def: GameDef<S, M, S> & { view?: undefined },
): Game<S, M, S>;
export function defineGame<S, M extends Moves<S>, V>(
  def: GameDef<S, M, V> & { view: (state: S, seat: Seat | null) => V },
): Game<S, M, V>;
export function defineGame(def: GameDef<any, any>): Game {
  return { ...def, '~game': true };
}

/** Rejects the current move. Nothing changes, and the player sees `reason`. */
export function refuse(reason: string): never {
  const error = new Error(reason);
  error.name = REFUSAL;
  throw error;
}

export function isRefusal(error: unknown): error is Error {
  return typeof error === 'object' && error !== null && (error as Error).name === REFUSAL;
}
