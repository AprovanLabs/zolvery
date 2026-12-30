// Nine Men's Morris. Points are cells of a seven by seven grid.
// Seat 0 plays piece 1 and seat 1 plays piece 2.
import { grid } from 'zolvery';

export const G = grid(7);
export const EMPTY = 0;
const PIECES = 9;
/** Plies without a capture that end in a draw. */
export const QUIET_LIMIT = 100;

const at = G.at;
/** Every row of three points that can hold a mill. */
export const MILLS: number[][] = [];
for (let k = 0; k < 3; k++) {
  const lo = k;
  const hi = 6 - k;
  MILLS.push([at(lo, lo), at(lo, 3), at(lo, hi)]);
  MILLS.push([at(lo, hi), at(3, hi), at(hi, hi)]);
  MILLS.push([at(hi, lo), at(hi, 3), at(hi, hi)]);
  MILLS.push([at(lo, lo), at(3, lo), at(hi, lo)]);
}
MILLS.push([at(0, 3), at(1, 3), at(2, 3)]);
MILLS.push([at(4, 3), at(5, 3), at(6, 3)]);
MILLS.push([at(3, 0), at(3, 1), at(3, 2)]);
MILLS.push([at(3, 4), at(3, 5), at(3, 6)]);

export const POINTS = G.cells.filter((i) => MILLS.some((m) => m.includes(i)));
/** The two mills through each point. */
export const THROUGH = G.fill((i) => MILLS.filter((m) => m.includes(i)));
/** The other two points of each mill through a point, flattened. */
const MATES = G.fill((i) => THROUGH[i].flatMap((m) => m.filter((j) => j !== i)));

export const LINKS: [number, number][] = MILLS.flatMap((m) => [
  [m[0], m[1]],
  [m[1], m[2]],
]);
export const NEXT = G.fill((i) => LINKS.flatMap(([a, b]) => (a === i ? [b] : b === i ? [a] : [])));

export const isPoint = (v: unknown): v is number => G.isCell(v) && NEXT[v].length > 0;

/** One whole turn. `from` is -1 when placing and `take` is -1 without a capture. */
export interface Play {
  from: number;
  to: number;
  take: number;
}

export type Ending = 'two' | 'stuck' | 'repeat' | 'quiet';

export interface State {
  board: number[];
  /** Pieces each seat has yet to place. */
  hand: number[];
  turn: number;
  last: Play | null;
  /** Positions since the last capture, once every piece is placed. */
  seen: string[];
  over: Ending | null;
}

export function start(board = G.fill(EMPTY), hand = [PIECES, PIECES], turn = 0): State {
  return {
    board,
    hand,
    turn,
    last: null,
    seen: hand[0] + hand[1] ? [] : [key(board, turn)],
    over: null,
  };
}

export function key(b: number[], turn: number) {
  let k = String(turn);
  for (let n = 0; n < 24; n++) k += b[POINTS[n]];
  return k;
}

/** Whether the piece at `i` stands in a mill. */
function inMill(b: number[], i: number) {
  const p = b[i];
  const m = MATES[i];
  return p !== EMPTY && ((b[m[0]] === p && b[m[1]] === p) || (b[m[2]] === p && b[m[3]] === p));
}

/** The mills through `i` that are complete. */
export const millsAt = (b: number[], i: number) =>
  THROUGH[i].filter((m) => b[i] !== EMPTY && m.every((j) => b[j] === b[i]));

export function count(b: number[], seat: number) {
  let n = 0;
  for (let k = 0; k < 24; k++) if (b[POINTS[k]] === seat + 1) n++;
  return n;
}

/** Pieces of `seat` that may be taken. Mills are safe while anything else is left. */
export function takeable(b: number[], seat: number): number[] {
  const free: number[] = [];
  const held: number[] = [];
  for (let k = 0; k < 24; k++) {
    const i = POINTS[k];
    if (b[i] === seat + 1) (inMill(b, i) ? held : free).push(i);
  }
  return free.length ? free : held;
}

export const flies = (b: number[], hand: number[], seat: number) =>
  hand[seat] === 0 && count(b, seat) === 3;

/** Where pieces may go this turn, before any capture. */
export function steps(b: number[], hand: number[], seat: number): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  if (hand[seat] > 0) {
    for (let k = 0; k < 24; k++) if (b[POINTS[k]] === EMPTY) out.push({ from: -1, to: POINTS[k] });
    return out;
  }
  const fly = flies(b, hand, seat);
  for (let k = 0; k < 24; k++) {
    const from = POINTS[k];
    if (b[from] !== seat + 1) continue;
    const to = fly ? POINTS : NEXT[from];
    for (let j = 0; j < to.length; j++) if (b[to[j]] === EMPTY) out.push({ from, to: to[j] });
  }
  return out;
}

/** Whether this step closes a mill. */
export function closes(b: number[], from: number, to: number, seat: number) {
  if (from >= 0) b[from] = EMPTY;
  b[to] = seat + 1;
  const yes = inMill(b, to);
  b[to] = EMPTY;
  if (from >= 0) b[from] = seat + 1;
  return yes;
}

export function plays(b: number[], hand: number[], seat: number): Play[] {
  const out: Play[] = [];
  let victims: number[] | null = null;
  for (const { from, to } of steps(b, hand, seat)) {
    if (closes(b, from, to, seat)) {
      victims ??= takeable(b, 1 - seat);
      for (const take of victims) out.push({ from, to, take });
    } else out.push({ from, to, take: -1 });
  }
  return out;
}

export function apply(b: number[], m: Play, seat: number) {
  if (m.from >= 0) b[m.from] = EMPTY;
  b[m.to] = seat + 1;
  if (m.take >= 0) b[m.take] = EMPTY;
  return b;
}

export function canMove(b: number[], hand: number[], seat: number) {
  if (hand[seat] > 0 || count(b, seat) === 3) return true;
  for (let k = 0; k < 24; k++) {
    const i = POINTS[k];
    if (b[i] !== seat + 1) continue;
    const to = NEXT[i];
    for (let j = 0; j < to.length; j++) if (b[to[j]] === EMPTY) return true;
  }
  return false;
}

/** Plays a legal turn. On a win `turn` stays with the winner. */
export function advance(s: State, m: Play) {
  const seat = s.turn;
  const foe = 1 - seat;
  apply(s.board, m, seat);
  if (m.from < 0) s.hand[seat]--;
  s.last = { from: m.from, to: m.to, take: m.take };
  if (count(s.board, foe) + s.hand[foe] < 3) s.over = 'two';
  else if (!canMove(s.board, s.hand, foe)) s.over = 'stuck';
  else {
    s.turn = foe;
    if (s.hand[0] + s.hand[1]) return;
    const k = key(s.board, foe);
    if (m.take >= 0) s.seen = [k];
    else s.seen.push(k);
    if (s.seen.filter((x) => x === k).length >= 3) s.over = 'repeat';
    else if (s.seen.length > QUIET_LIMIT) s.over = 'quiet';
  }
}
