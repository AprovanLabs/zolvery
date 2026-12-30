// Dots and Boxes. Lines and boxes hold the seat that drew or closed them, plus one.
import { type EdgeGrid, edgeGrid } from 'zolvery';

const BOARDS: Record<number, EdgeGrid> = {};
export const boardOf = (n: number): EdgeGrid => {
  BOARDS[n] ??= edgeGrid(n);
  return BOARDS[n];
};

export interface State {
  size: number;
  lines: number[];
  boxes: number[];
  scores: number[];
  turn: number;
  /** Every line in the order drawn. */
  order: number[];
}

export function start(size: number, seats: number): State {
  const g = boardOf(size);
  return {
    size,
    lines: g.fillEdges(0),
    boxes: g.fill(0),
    scores: Array(seats).fill(0),
    turn: 0,
    order: [],
  };
}

export const finished = (s: State) => s.order.length === s.lines.length;

/** Draws a line for the seat to move. Closing a box earns another turn. */
export function advance(s: State, e: number) {
  const g = boardOf(s.size);
  const closed = g.closes(s.lines, e);
  s.lines[e] = s.turn + 1;
  s.order.push(e);
  for (const b of closed) s.boxes[b] = s.turn + 1;
  s.scores[s.turn] += closed.length;
  if (!closed.length) s.turn = (s.turn + 1) % s.scores.length;
  return closed.length;
}

export function leaders(scores: readonly number[]) {
  const top = Math.max(...scores);
  return scores.flatMap((n, i) => (n === top ? [i] : []));
}

/** The latest turn: who played it, its lines, and the boxes it closed. */
export function latestTurn(s: State) {
  let k = s.order.length;
  const seat = k ? s.lines[s.order[k - 1]] - 1 : -1;
  while (k > 0 && s.lines[s.order[k - 1]] === seat + 1) k--;
  const lines = s.order.slice(k);
  const g = boardOf(s.size);
  const took = g.cells.filter(
    (b) => s.boxes[b] === seat + 1 && g.sides(b).some((e) => lines.includes(e)),
  );
  return { seat, lines, took };
}
