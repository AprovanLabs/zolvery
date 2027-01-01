// Finds where a painting was made from, knowing only the painting and the map.
import {
  apart,
  bearing,
  CANVAS,
  MAP,
  type Painted,
  type Painting,
  SIZE,
  type Stand,
  standable,
  turn,
  type Valley,
} from './valley';

const PER_DEGREE = CANVAS.w / (2 * CANVAS.half);
const FOCAL = PER_DEGREE / (Math.PI / 180);

/** How closely a reader takes in a painting. */
export interface Eye {
  /** Degrees of sideways error that count as one mistake. */
  across: number;
  /** Share of size error that counts as one mistake. */
  size: number;
  /** Whether hills and the lake are read too. */
  land: boolean;
}

export const SHARP: Eye = { across: 4, size: 0.12, land: true };
export const CASUAL: Eye = { across: 10, size: 0.35, land: true };

interface Clue {
  kind: string;
  off: number;
  d: number;
  weight: number;
}
interface Thing {
  kind: string;
  x: number;
  y: number;
  weight: number;
}

const clue = (p: Painted<string>, tall: number, weight: number): Clue => ({
  kind: p.kind,
  off: (p.x - CANVAS.w / 2) / PER_DEGREE,
  d: (tall * FOCAL) / p.tall,
  weight,
});

export interface Fit extends Stand {
  /** How badly the view from here fits the painting. 0 is perfect. */
  miss: number;
}

function read(v: Valley, p: Painting, eye: Eye) {
  const clues = p.marks.map((m) => clue(m, SIZE[m.kind][0], 1));
  const things: Thing[] = v.marks.map((m) => ({ ...m, weight: 1 }));
  if (eye.land) {
    for (const h of v.hills) {
      things.push({ kind: h.shape, x: h.x, y: h.y, weight: 0.6 });
      const seen = p.hills.find((q) => q.kind === h.shape);
      if (seen) clues.push(clue(seen, h.tall, 0.6));
    }
    if (p.lake.length) {
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = 0; i < p.lake.length; i += 2) {
        lo = Math.min(lo, p.lake[i]);
        hi = Math.max(hi, p.lake[i]);
      }
      lo = Math.max(0, lo);
      hi = Math.min(CANVAS.w, hi);
      if (hi > lo)
        clues.push({
          kind: 'lake',
          off: ((lo + hi) / 2 - CANVAS.w / 2) / PER_DEGREE,
          d: 0,
          weight: 0.5,
        });
    }
    const mid = middle(v);
    things.push({ kind: 'lake', ...mid, weight: 0.5 });
  }
  return { clues, things };
}

export function middle(v: Valley) {
  let x = 0;
  let y = 0;
  for (const [a, b] of v.lake) {
    x += a;
    y += b;
  }
  return { x: x / v.lake.length, y: y / v.lake.length };
}

/** The best way to face from one spot, and how well that fits. */
function fitter(v: Valley, p: Painting, eye: Eye, known?: number) {
  const { clues, things } = read(v, p, eye);
  const kinds = things.map((t) => clues.flatMap((c, k) => (c.kind === t.kind ? [k] : [])));
  const used = clues.map(() => false);
  const MISSING = 4;
  const base = clues.reduce((n, c) => n + MISSING * c.weight, 0);
  // The surest clue proposes ways to face.
  let lead = clues[0];
  let fewest = Infinity;
  for (const c of clues) {
    const n = things.filter((t) => t.kind === c.kind).length + (c.weight < 1 ? 10 : 0);
    if (n < fewest) {
      fewest = n;
      lead = c;
    }
  }
  return (x: number, y: number): Fit => {
    const here = { x, y };
    const b = things.map((t) => bearing(here, t));
    const d = things.map((t) => apart(here, t));
    const cost = (facing: number) => {
      let sum = base;
      used.fill(false);
      for (let i = 0; i < things.length; i++) {
        const off = turn(b[i] - facing);
        let best = Math.abs(off) < CANVAS.half ? MISSING : 0;
        let pick = -1;
        for (const k of kinds[i]) {
          if (used[k]) continue;
          const c = clues[k];
          const e1 = (off - c.off) / eye.across;
          const e2 = c.d ? Math.log(Math.max(1, d[i]) / c.d) / eye.size : 0;
          // Matching a clue saves the price of leaving it unmatched.
          const e = Math.min(MISSING, e1 * e1 + e2 * e2) - MISSING;
          if (e < best) {
            best = e;
            pick = k;
          }
        }
        if (pick >= 0) used[pick] = true;
        sum += best * things[i].weight;
      }
      return sum;
    };
    const tries: number[] = [];
    if (known !== undefined) tries.push(known);
    else if (lead)
      things.forEach((t, i) => {
        if (t.kind === lead.kind) tries.push(b[i] - lead.off);
      });
    let top: Fit = { x, y, facing: 0, miss: Infinity };
    for (const f of tries) {
      const miss = cost(f);
      if (miss < top.miss) top = { x, y, facing: f, miss };
    }
    return top;
  };
}

/** Every spot tried on a grid, best first. */
export function fits(v: Valley, p: Painting, eye = SHARP, step = 20, known?: number): Fit[] {
  const fit = fitter(v, p, eye, known);
  const out: Fit[] = [];
  for (let y = step / 2 + 5; y < MAP.h; y += step)
    for (let x = step / 2; x < MAP.w; x += step) if (standable(v, x, y)) out.push(fit(x, y));
  out.sort((a, b) => a.miss - b.miss);
  return out;
}

/** The spot that best explains a painting. */
export function locate(v: Valley, p: Painting, eye = SHARP, step = 20, known?: number): Fit {
  const fit = fitter(v, p, eye, known);
  const all = fits(v, p, eye, step, known);
  let top: Fit = all[0] ?? { x: MAP.w / 2, y: MAP.h / 2, facing: 0, miss: Infinity };
  for (const start of all.slice(0, 3)) {
    let at = start;
    for (let by = step / 2; by >= 1; by /= 2)
      for (let moved = true, n = 0; moved && n < 6; n++) {
        moved = false;
        for (const [dx, dy] of [
          [by, 0],
          [-by, 0],
          [0, by],
          [0, -by],
        ]) {
          const f = fit(at.x + dx, at.y + dy);
          if (f.miss < at.miss) {
            at = f;
            moved = true;
          }
        }
      }
    if (at.miss < top.miss) top = at;
  }
  return top;
}

/** The way to face from a spot so the view comes closest to a painting. */
export function faceFrom(v: Valley, p: Painting, x: number, y: number): Stand {
  const f = fitter(v, p, CASUAL)(x, y);
  if (Number.isFinite(f.miss)) return { x, y, facing: f.facing };
  return { x, y, facing: bearing({ x, y }, { x: MAP.w / 2, y: MAP.h / 2 }) };
}
