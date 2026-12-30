// Fetlar Hnefatafl on an 11 by 11 board.
import { grid, ORTHO } from 'zolvery';

export const N = 11;
export const board = grid(N);
export const CELLS = board.size;
export const THRONE = board.at(5, 5);
export const CORNERS = [0, 10, 110, 120];

export const EMPTY = 0;
export const ATTACKER = 1;
export const DEFENDER = 2;
export const KING = 3;

/** Sides, in the order they move. */
export const ATTACK = 0;
export const DEFEND = 1;

export type Cells = number[] | Uint8Array;
export interface Step {
  from: number;
  to: number;
}

const SETUP = [
  '...aaaaa...',
  '.....a.....',
  '...........',
  'a....d....a',
  'a...ddd...a',
  'aa.ddkdd.aa',
  'a...ddd...a',
  'a....d....a',
  '...........',
  '.....a.....',
  '...aaaaa...',
];

export const parse = (rows: readonly string[]): number[] =>
  [...rows.join('')].map((ch) => Math.max(0, '.adk'.indexOf(ch)));
export const opening = () => parse(SETUP);

export const isCorner = (c: number) => c === 0 || c === 10 || c === 110 || c === 120;
export const isRestricted = (c: number) => c === THRONE || isCorner(c);
export const isEdge = (c: number) => {
  const r = board.row(c);
  const k = board.col(c);
  return r === 0 || r === N - 1 || k === 0 || k === N - 1;
};
export const sideOf = (p: number) => (p === EMPTY ? -1 : p === ATTACKER ? ATTACK : DEFEND);

/** NEXT[c * 4 + d] is the neighbor of c in ORTHO[d], or -1. A table keeps the search fast. */
export const NEXT: number[] = [];
for (const c of board.cells) for (let d = 0; d < 4; d++) NEXT[c * 4 + d] = board.step(c, ORTHO[d]);

export const canStop = (p: number, c: number) => p === KING || !isRestricted(c);

/** Every square the piece on `from` can reach. */
export function targets(b: Cells, from: number): number[] {
  const p = b[from];
  const out: number[] = [];
  if (p === EMPTY) return out;
  for (let d = 0; d < 4; d++) {
    for (let c = NEXT[from * 4 + d]; c >= 0 && b[c] === EMPTY; c = NEXT[c * 4 + d])
      if (canStop(p, c)) out.push(c);
  }
  return out;
}

/** Every move `side` may make. */
export function movesOf(b: Cells, side: number): Step[] {
  const out: Step[] = [];
  for (const from of board.cells)
    if (sideOf(b[from]) === side) for (const to of targets(b, from)) out.push({ from, to });
  return out;
}

export function hasMove(b: Cells, side: number): boolean {
  for (let c = 0; c < CELLS; c++) {
    const p = b[c];
    if (p === EMPTY || sideOf(p) !== side) continue;
    for (let d = 0; d < 4; d++) {
      for (let t = NEXT[c * 4 + d]; t >= 0 && b[t] === EMPTY; t = NEXT[t * 4 + d])
        if (canStop(p, t)) return true;
    }
  }
  return false;
}

/** Whether square `c` helps `side` close a trap. */
function hostile(b: Cells, c: number, side: number): boolean {
  const p = b[c];
  if (p !== EMPTY) return sideOf(p) === side;
  // Corners and the empty throne are hostile to both. The king on the throne
  // is hostile to attackers as any defender is, and friendly to defenders.
  return isRestricted(c);
}

/** The square of the piece taken in direction `d` by the piece on `at`, or -1. */
export function caught(b: Cells, at: number, d: number): number {
  const mid = NEXT[at * 4 + d];
  if (mid < 0) return -1;
  const side = sideOf(b[at]);
  if (b[mid] !== (side === ATTACK ? DEFENDER : ATTACKER)) return -1;
  const far = NEXT[mid * 4 + d];
  return far >= 0 && hostile(b, far, side) ? mid : -1;
}

/** Moves a piece and removes what it takes. Returns the squares cleared. */
export function play(b: Cells, from: number, to: number): number[] {
  b[to] = b[from];
  b[from] = EMPTY;
  const taken: number[] = [];
  for (let d = 0; d < 4; d++) {
    const c = caught(b, to, d);
    if (c >= 0) {
      b[c] = EMPTY;
      taken.push(c);
    }
  }
  return taken;
}

/** Four attackers around the king, or three when he stands beside the throne. */
export function kingTaken(b: Cells, king: number): boolean {
  if (isEdge(king)) return false;
  for (let d = 0; d < 4; d++) {
    const c = NEXT[king * 4 + d];
    if (b[c] !== ATTACKER && c !== THRONE) return false;
  }
  return true;
}

/**
 * Whether attackers wall every piece of the king's side off from the edge.
 * The search runs out from the king through every square without an attacker,
 * then checks that no guard is left outside.
 */
export function encircled(b: Cells, king: number): boolean {
  if (isEdge(king)) return false;
  const seen = new Uint8Array(CELLS);
  const stack = [king];
  seen[king] = 1;
  let found = 0;
  while (stack.length) {
    const c = stack.pop()!;
    if (b[c] >= DEFENDER) found++;
    for (let d = 0; d < 4; d++) {
      const t = NEXT[c * 4 + d];
      if (seen[t] || b[t] === ATTACKER) continue;
      if (isEdge(t)) return false;
      seen[t] = 1;
      stack.push(t);
    }
  }
  for (let c = 0; c < CELLS; c++) if (b[c] >= DEFENDER) found--;
  return found === 0;
}

export type Ending = 'escaped' | 'captured' | 'encircled' | 'stuck' | 'repeated' | 'quiet' | 'long';

/** How a move by `side` decides the game, if it does. */
export function decide(b: Cells, side: number, king: number): Ending | null {
  if (side === DEFEND) {
    if (isCorner(king)) return 'escaped';
  } else {
    if (kingTaken(b, king)) return 'captured';
    if (encircled(b, king)) return 'encircled';
  }
  return hasMove(b, 1 - side) ? null : 'stuck';
}

export const count = (b: Cells, side: number) => b.filter((p) => sideOf(p) === side).length;

/** A short fingerprint of a position and the side to move. */
export function fingerprint(b: Cells, side: number): string {
  let x = 0x811c9dc5 ^ side;
  let y = 5381 + side;
  for (let c = 0; c < CELLS; c++) {
    x = Math.imul(x ^ (b[c] + 1), 0x01000193);
    y = (Math.imul(y, 33) + b[c] + 1) | 0;
  }
  return (x >>> 0).toString(36) + (y >>> 0).toString(36);
}
