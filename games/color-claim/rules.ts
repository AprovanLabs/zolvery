import { type FloodBoard, flood, grid, type Random, type Result, refuse, type Seat } from 'zolvery';

export const SIZE = 9;
export const COLORS = 6;
export const g = grid(SIZE);
/** Tiles that win. */
export const GOAL = Math.floor(g.size / 2) + 1;
/** Seat 0 starts at the bottom left and seat 1 at the top right. */
export const HOMES = [g.at(SIZE - 1, 0), g.at(0, SIZE - 1)];

const NEAR = g.cells.map((i) => g.neighbors(i));
export const board: FloodBoard = { size: g.size, neighbors: (i) => NEAR[i] };

export interface Field {
  /** The color of each tile. */
  tiles: number[];
  /** The seat holding each tile, or -1. */
  owner: number[];
  /** The color each seat holds now. */
  held: number[];
  counts: number[];
  turn: Seat;
}

export interface State extends Field {
  moves: number;
  last: { seat: Seat; color: number; took: number[]; fenced: number[] } | null;
}

export function start(random: Random): State {
  const tiles = g.fill(0);
  for (const i of g.cells) {
    // Neighbors rarely match, so patches stay small.
    const before = [g.step(i, [-1, 0]), g.step(i, [0, -1])].filter((j) => j >= 0);
    let c = random.int(0, COLORS - 1);
    if (before.some((j) => tiles[j] === c)) c = random.int(0, COLORS - 1);
    tiles[i] = c;
  }
  if (tiles[HOMES[0]] === tiles[HOMES[1]]) tiles[HOMES[1]] = (tiles[HOMES[0]] + 1) % COLORS;
  const owner = g.fill(-1);
  const held = HOMES.map((h) => tiles[h]);
  const counts = HOMES.map((h, seat) => {
    const mine = [h, ...flood(board, h, (i) => tiles[i] === held[seat])];
    for (const i of mine) owner[i] = seat;
    return mine.length;
  });
  return { tiles, owner, held, counts, turn: random.int(0, 1), moves: 0, last: null };
}

/** Colors touching the mover's patch that neither seat holds, or any free color when none touch. */
export function choices(f: Field): number[] {
  const seen = [false, false, false, false, false, false];
  for (let i = 0; i < g.size; i++) {
    if (f.owner[i] !== f.turn) continue;
    for (const j of NEAR[i]) if (f.owner[j] < 0) seen[f.tiles[j]] = true;
  }
  seen[f.held[0]] = false;
  seen[f.held[1]] = false;
  const out: number[] = [];
  for (let c = 0; c < COLORS; c++) if (seen[c]) out.push(c);
  if (!out.length) for (let c = 0; c < COLORS; c++) if (!f.held.includes(c)) out.push(c);
  return out;
}
export const area = (f: Field, seat: Seat) => g.cells.filter((i) => f.owner[i] === seat);
export const over = (f: Field) => f.counts[0] >= GOAL || f.counts[1] >= GOAL;

/** What choosing `color` would win for `seat`: tiles of that color, then tiles fenced off. */
export function gain(f: Field, seat: Seat, color: number) {
  const owner = f.owner.slice();
  const took = flood(board, area(f, seat), (i) => owner[i] < 0 && f.tiles[i] === color);
  for (const i of took) owner[i] = seat;
  let fenced: number[] = [];
  if (took.length) {
    const reach = new Uint8Array(g.size);
    for (const i of flood(board, area(f, 1 - seat), (i) => owner[i] < 0)) reach[i] = 1;
    fenced = g.cells.filter((i) => owner[i] < 0 && !reach[i]);
    for (const i of fenced) owner[i] = seat;
  }
  return { owner, took, fenced };
}

/** The field after the mover chooses `color`. Tiles keep their colors here, which is enough for search. */
export function after(f: Field, color: number): Field {
  const { owner, took, fenced } = gain(f, f.turn, color);
  const held = f.held.slice();
  const counts = f.counts.slice();
  held[f.turn] = color;
  counts[f.turn] += took.length + fenced.length;
  return { tiles: f.tiles, owner, held, counts, turn: 1 - f.turn };
}

export function claim(s: State, color: unknown) {
  if (!Number.isInteger(color) || (color as number) < 0 || (color as number) >= COLORS)
    refuse('Choose one of the colors');
  const c = color as number;
  if (c === s.held[s.turn]) refuse('You already hold that color');
  if (c === s.held[1 - s.turn]) refuse('Your opponent holds that color');
  if (!choices(s).includes(c)) refuse('Choose a color that touches your patch');
  const { owner, took, fenced } = gain(s, s.turn, c);
  s.owner = owner;
  for (const i of g.cells) if (owner[i] === s.turn) s.tiles[i] = c;
  s.held[s.turn] = c;
  s.counts[s.turn] += took.length + fenced.length;
  s.last = { seat: s.turn, color: c, took, fenced };
  s.moves++;
  s.turn = 1 - s.turn;
}

export function outcome(s: State): Result | null {
  if (!over(s)) return null;
  const w = s.counts[0] >= GOAL ? 0 : 1;
  return { winners: [w] };
}
