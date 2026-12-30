// Where every spot of the board is drawn, in units of one step.
import { ARM, type Board, basePlace, CORNER, centerPlace, placeOf, RUN } from './board';

export interface Pt {
  x: number;
  y: number;
}

export interface Layout {
  /** Position of each place from `placeOf`. */
  at: Pt[];
  /** Holes of each seat's base. */
  bases: Pt[][];
  /** Degrees to turn each base. */
  turns: number[];
  /** Degrees to turn each seat's arm, clockwise from the bottom. */
  angles: number[];
  box: { x: number; y: number; w: number; h: number };
}

/** Half the width of an arm. */
const HALF = 2;

/** Lays out the board with `bottom`'s arm nearest the viewer. Play runs clockwise. */
export function layout(b: Board, bottom: number): Layout {
  const n = b.seats;
  const inner = HALF / Math.tan(Math.PI / n);
  const outer = inner + RUN - 1;
  const angle = (seat: number) => ((((seat - bottom) % n) + n) % n) * ((2 * Math.PI) / n);
  const turn = (seat: number, x: number, y: number): Pt => {
    const a = angle(seat);
    return { x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) };
  };
  // `u` runs along the direction of play on the outer edge, `r` outward.
  const put = (seat: number, u: number, r: number) => turn(seat, -u, r);

  const at: Pt[] = [];
  for (let s = 0; s < n; s++) {
    const next = (s + 1) % n;
    for (let k = 0; k < ARM; k++)
      at[s * ARM + k] =
        k <= CORNER
          ? put(s, HALF, outer - k)
          : k <= 2 * CORNER
            ? put(next, -HALF, inner + k - CORNER)
            : put(next, -HALF + k - 2 * CORNER, outer);
  }
  at[centerPlace(b)] = { x: 0, y: 0 };

  const bases: Pt[][] = [];
  const turns: number[] = [];
  for (let s = 0; s < n; s++) {
    for (let h = 0; h < b.each; h++) at[placeOf(b, s, n * ARM - 1 + h)] = put(s, 0, outer - 1 - h);
    // The base waits in the gap just past the start.
    // Turned to sit square in the gap between two arms.
    const lean = Math.PI / n;
    const far = n === 4 ? 9.4 : n === 5 ? 9.6 : 10.6;
    const tilt = n === 4 ? 0 : lean;
    const cu = Math.sin(lean) * far;
    const cr = Math.cos(lean) * far;
    at[basePlace(b, s)] = put(s, cu, cr);
    turns.push(((angle(s) + tilt) * 180) / Math.PI);
    const holes: Pt[] = [];
    for (let h = 0; h < b.each; h++) {
      const dr = b.each === 2 ? 0 : h < 2 ? 0.52 : -0.52;
      const du = b.each === 3 && h === 2 ? 0 : h % 2 ? 0.52 : -0.52;
      holes.push(
        put(
          s,
          cu + du * Math.cos(tilt) + dr * Math.sin(tilt),
          cr - du * Math.sin(tilt) + dr * Math.cos(tilt),
        ),
      );
    }
    bases.push(holes);
  }

  const all = at.concat(...bases);
  const pad = 0.95;
  const x0 = Math.min(...all.map((p) => p.x)) - pad;
  const x1 = Math.max(...all.map((p) => p.x)) + pad;
  const y0 = Math.min(...all.map((p) => p.y)) - pad;
  const y1 = Math.max(...all.map((p) => p.y)) + pad;
  return {
    at,
    bases,
    turns,
    angles: Array.from({ length: n }, (_, s) => (angle(s) * 180) / Math.PI),
    box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 },
  };
}
