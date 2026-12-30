// Bagh-Chal. Four tigers hunt twenty goats on a five by five board of points.
import { ALL_DIRS, lineBoard } from 'zolvery';

export const G = lineBoard(5, 5, 'crossed');
export const EMPTY = 0;
export const GOAT = 1;
export const TIGER = 2;
export const GOATS = 20;
/** Goats the tigers must catch to win. */
export const GOAL = 5;
/** Plies without a catch, once every goat is placed, that end in a draw. */
export const QUIET_LIMIT = 100;

export const NEXT = G.fill((i) => G.neighbors(i));
/** Jumps from each point, flattened as pairs of the point jumped and the landing. */
export const LEAPS = G.fill((i) =>
  ALL_DIRS.flatMap((d) => (G.step(i, d, 2) >= 0 ? [G.step(i, d), G.step(i, d, 2)] : [])),
);

/** `from` is -1 when a goat is placed. */
export interface Play {
  from: number;
  to: number;
}

export type Ending = 'caught' | 'trapped' | 'stuck' | 'quiet';

export interface State {
  board: number[];
  /** The seat that plays the tigers. */
  tigers: number;
  /** `GOAT` or `TIGER`. On a win it stays with the winner. */
  side: number;
  /** Goats yet to be placed. */
  hand: number;
  caught: number;
  last: (Play & { took: number }) | null;
  /** Positions since the last catch, once every goat is placed. */
  seen: string[];
  over: Ending | null;
}

export const seatOf = (s: State, side: number) => (side === TIGER ? s.tigers : 1 - s.tigers);

export const opening = () =>
  G.fill((i) => (i === 0 || i === 4 || i === 20 || i === 24 ? TIGER : 0));

export const key = (b: number[], side: number) => side + b.join('');

export function start(tigers = 0, board = opening(), hand = GOATS, side = GOAT, caught = 0): State {
  return {
    board,
    tigers,
    side,
    hand,
    caught,
    last: null,
    seen: hand ? [] : [key(board, side)],
    over: null,
  };
}

/** The goat a move catches, or -1. */
export function prey(b: number[], from: number, to: number) {
  if (from < 0 || b[from] !== TIGER) return -1;
  const l = LEAPS[from];
  for (let k = 0; k < l.length; k += 2) if (l[k + 1] === to) return l[k];
  return -1;
}

/** Every move the pieces allow, catches first. */
export function plays(b: number[], hand: number, side: number): Play[] {
  const out: Play[] = [];
  if (side === GOAT && hand > 0) {
    for (let i = 0; i < 25; i++) if (b[i] === EMPTY) out.push({ from: -1, to: i });
    return out;
  }
  if (side === TIGER)
    for (let i = 0; i < 25; i++) {
      if (b[i] !== TIGER) continue;
      const l = LEAPS[i];
      for (let k = 0; k < l.length; k += 2)
        if (b[l[k]] === GOAT && b[l[k + 1]] === EMPTY) out.push({ from: i, to: l[k + 1] });
    }
  for (let i = 0; i < 25; i++) {
    if (b[i] !== side) continue;
    const n = NEXT[i];
    for (let k = 0; k < n.length; k++) if (b[n[k]] === EMPTY) out.push({ from: i, to: n[k] });
  }
  return out;
}

/** How many moves the tiger on `i` has, repeats included. */
export function room(b: number[], i: number) {
  let r = 0;
  const n = NEXT[i];
  for (let k = 0; k < n.length; k++) if (b[n[k]] === EMPTY) r++;
  const l = LEAPS[i];
  for (let k = 0; k < l.length; k += 2) if (b[l[k]] === GOAT && b[l[k + 1]] === EMPTY) r++;
  return r;
}

export function canMove(b: number[], hand: number, side: number) {
  if (side === GOAT && hand > 0) return true;
  for (let i = 0; i < 25; i++) {
    if (b[i] !== side) continue;
    if (side === TIGER) {
      if (room(b, i)) return true;
      continue;
    }
    const n = NEXT[i];
    for (let k = 0; k < n.length; k++) if (b[n[k]] === EMPTY) return true;
  }
  return false;
}

/** Plays a move in place and returns the point of the goat caught, or -1. */
export function apply(b: number[], m: Play) {
  if (m.from < 0) {
    b[m.to] = GOAT;
    return -1;
  }
  const took = prey(b, m.from, m.to);
  if (took >= 0) b[took] = EMPTY;
  b[m.to] = b[m.from];
  b[m.from] = EMPTY;
  return took;
}

/** Whether a move would bring back a position already played. */
export function repeats(s: State, m: Play) {
  if (s.hand > 0 || prey(s.board, m.from, m.to) >= 0) return false;
  const b = s.board.slice();
  apply(b, m);
  return s.seen.includes(key(b, 3 - s.side));
}

/** Every move allowed now. Once all goats are placed, no position may come back. */
export const legal = (s: State) => plays(s.board, s.hand, s.side).filter((m) => !repeats(s, m));

export function advance(s: State, m: Play) {
  const took = apply(s.board, m);
  if (m.from < 0) s.hand--;
  if (took >= 0) s.caught++;
  s.last = { from: m.from, to: m.to, took };
  const foe = 3 - s.side;
  if (s.caught >= GOAL) s.over = 'caught';
  else if (!canMove(s.board, s.hand, foe)) s.over = foe === TIGER ? 'trapped' : 'stuck';
  else {
    s.side = foe;
    if (s.hand > 0) return;
    const k = key(s.board, foe);
    if (took >= 0) s.seen = [k];
    else s.seen.push(k);
    if (!plays(s.board, 0, foe).some((x) => !repeats(s, x))) {
      s.over = foe === TIGER ? 'trapped' : 'stuck';
      s.side = 3 - foe;
    } else if (s.seen.length > QUIET_LIMIT) s.over = 'quiet';
  }
}
