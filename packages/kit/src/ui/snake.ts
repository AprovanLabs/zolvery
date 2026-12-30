// Lays a line of dominoes out so it winds back and forth inside a fixed width.
import { type Domino, type DominoLine, dominoHalves, isDouble } from '../play/dominoes';

/** A box in units of half a domino. */
export interface Box2 {
  x: number;
  y: number;
  across: boolean;
}

/** A placed domino. `a` is its left or top half. */
export interface Laid extends Box2 {
  tile: Domino;
  index: number;
  a: number;
  b: number;
}

interface Walk {
  /** The edge the next domino touches. */
  x: number;
  /** The row the line runs along. */
  y: number;
  dir: 1 | -1;
  /** 1 winds downward, -1 upward. */
  turn: 1 | -1;
  half: number;
  /** 0 runs across, 1 has begun a corner, 2 has finished one. */
  bend: 0 | 1 | 2;
  /** The column of the corner. */
  col: number;
}

/** The top of a box `h` tall that starts `d` rows past the row `y`. */
const down = (w: Walk, d: number, h: number) => (w.turn > 0 ? w.y + d : w.y + 1 - d - h);

function step(w: Walk, double: boolean): Box2 & { back: boolean } {
  const back = w.turn < 0;
  if (w.bend === 1) {
    w.bend = 2;
    const h = double ? 1 : 2;
    const box = double
      ? { x: w.col - 0.5, y: down(w, 2, 1), across: true, back }
      : { x: w.col, y: down(w, 2, 2), across: false, back };
    w.y = down(w, 1 + h, 1);
    w.dir = w.dir > 0 ? -1 : 1;
    const edge = double ? 0.5 : 0;
    w.x = w.dir > 0 ? w.col + 1 + edge : w.col - edge;
    return box;
  }
  const room = (w.dir * w.half - w.x) * w.dir;
  if (!double && w.bend === 0 && room < 4.5) {
    w.col = w.dir > 0 ? w.x : w.x - 1;
    w.bend = 1;
    return { x: w.col, y: down(w, 0, 2), across: false, back };
  }
  w.bend = 0;
  const len = double ? 1 : 2;
  const x = w.dir > 0 ? w.x : w.x - len;
  w.x += w.dir * len;
  return double
    ? { x, y: w.y - 0.5, across: false, back: false }
    : { x, y: w.y, across: true, back: w.dir < 0 };
}

/**
 * Places every domino of a line, winding outward from the first one laid
 * within `span` halves. Also gives the place past each end.
 */
export function snake(line: DominoLine, span = 16) {
  const { tiles, start } = line;
  const laid: Laid[] = [];
  if (!tiles.length) return { laid, left: null as Box2 | null, right: null as Box2 | null };
  const half = span / 2;
  const put = (index: number, s: Box2 & { back: boolean }, near: number, far: number) =>
    laid.push({
      tile: tiles[index],
      index,
      x: s.x,
      y: s.y,
      across: s.across,
      a: s.back ? far : near,
      b: s.back ? near : far,
    });
  const cross = isDouble(tiles[start]);
  const [a, b] = dominoHalves(tiles[start]);
  const x0 = cross ? -0.5 : -1;
  put(start, { x: x0, y: cross ? -0.5 : 0, across: !cross, back: false }, a, b);
  const walk = (x: number, dir: 1 | -1): Walk => ({
    x,
    y: 0,
    dir,
    turn: dir,
    half,
    bend: 0,
    col: 0,
  });
  const right = walk(-x0, 1);
  const left = walk(x0, -1);
  for (let i = start + 1; i < tiles.length; i++) {
    const [p, q] = dominoHalves(tiles[i]);
    put(i, step(right, p === q), p, q);
  }
  for (let i = start - 1; i >= 0; i--) {
    const [p, q] = dominoHalves(tiles[i]);
    put(i, step(left, p === q), q, p);
  }
  laid.sort((m, n) => m.index - n.index);
  const ahead = (w: Walk): Box2 => {
    const { x, y, across } = step({ ...w }, false);
    return { x, y, across };
  };
  return { laid, left: ahead(left) as Box2 | null, right: ahead(right) as Box2 | null };
}

export interface Frame {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The area a layout covers with both open places, in half dominoes. */
export function frameOf(s: ReturnType<typeof snake>): Frame {
  let x0 = -4;
  let x1 = 4;
  let y0 = -2;
  let y1 = 3;
  for (const b of [...s.laid, s.left, s.right]) {
    if (!b) continue;
    x0 = Math.min(x0, b.x);
    x1 = Math.max(x1, b.x + (b.across ? 2 : 1));
    y0 = Math.min(y0, b.y);
    y1 = Math.max(y1, b.y + (b.across ? 1 : 2));
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
