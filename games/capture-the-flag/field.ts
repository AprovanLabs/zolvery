// The field, its terrain, and the lanes through it.
import {
  type ArenaMap,
  type ArenaOpening,
  type ArenaPiece,
  arenaMaps,
  court,
  type SportSide,
  type SportSpot,
} from 'zolvery';

export const W = 1160;
export const H = 660;
export const CX = W / 2;
export const MID = H / 2;
/** Radius of a runner. */
export const SIZE = 20;
/** Distance of each flag from its end. */
export const BASE = 100;
/** Radius of the circle around each flag that its own side stays out of. */
export const RING = 90;
/** How far in front of each flag its cover stands. */
export const SCREEN = 315;
/** How far from its end the lanes of a half begin. */
export const DEEP = 440;
/** Where the runner at the back of each side starts. */
export const BACK = { x: 250, y: MID + 150 };

export const field = court({ width: W, height: H, line: BASE });

const hedge = (ax: number, ay: number, bx: number, by: number): ArenaPiece => ({
  kind: 'hedge',
  ax,
  ay: MID + ay,
  bx,
  by: MID + by,
  r: 15,
});

export const MAPS = arenaMaps({
  court: field,
  radius: SIZE,
  gap: 104,
  // Room to circle each flag, and for the runner who starts at the back.
  keep: [
    { x: BASE, y: MID, r: RING + 110 },
    { ...BACK, r: 90 },
  ],
  fixed: {
    classic: [
      hedge(SCREEN, -60, SCREEN, 60),
      hedge(440, -190, 520, -190),
      hedge(440, 190, 520, 190),
    ],
  },
  // A way from flag to flag that doesn't wind too far.
  playable: (m) => m.route(field.home(0), field.home(1)).far < 1250,
});

export const CLASSIC = MAPS.fixed('classic');

/** Whether `p` stands on `side`'s own half. */
export const home = (side: SportSide, p: SportSpot) => field.depth(side, p.x) < CX;

/** The nearest place to `y` on `side`'s half, `d` from its end, that a runner fits. */
export function spotOn(m: ArenaMap, side: SportSide, d: number, y: number, r = SIZE + 6) {
  const x = field.at(side, d);
  if (m.room(x, y) >= r) return { x, y };
  for (let k = 10; k < H; k += 10)
    for (const yy of [y - k, y + k])
      if (yy >= 40 && yy <= H - 40 && m.room(x, yy) >= r) return { x, y: yy };
  return m.stand(x, y, r);
}

/** A row of ways through one half of the field. */
export interface Gate {
  /** How far from the half's end it lies. */
  d: number;
  /** Places on it, from the top of the field down. */
  at: SportSpot[];
}

/** How computer runners read a map. */
export interface Reading {
  /** For each half, the ways in from the middle line toward its flag. */
  gates: [Gate, Gate][];
  /** For each side, places just inside its own half. */
  exits: SportSpot[][];
}

/** Up to `most` places spread over some openings. */
function spreadOver(list: ArenaOpening[], most: number): SportSpot[] {
  // The widest openings, kept in order.
  const kept = list
    .slice()
    .sort((a, b) => b.width - a.width || a.y - b.y)
    .slice(0, most)
    .sort((a, b) => a.y - b.y);
  const share = kept.map(() => 1);
  const each = (i: number) => kept[i].width / share[i];
  for (let n = kept.length; n < most && kept.length; ) {
    const top = Math.max(...kept.map((_, i) => each(i)));
    if (top < 180) break;
    // Openings of a size share alike, so both edges of the field read the same.
    const tied = kept.flatMap((_, i) => (each(i) > top - 10 ? [i] : []));
    if (n + tied.length > most) break;
    for (const i of tied) share[i]++;
    n += tied.length;
  }
  const out: SportSpot[] = [];
  kept.forEach((o, k) => {
    const n = share[k];
    let y = o.y;
    // Through a wide opening at an edge, pass near the obstacle beside it.
    if (n === 1 && kept.length > 1) {
      if (o.from <= SIZE && o.to < H - SIZE - 10) y = Math.max(y, o.to - 60);
      else if (o.to >= H - SIZE - 10 && o.from > SIZE) y = Math.min(y, o.from + 60);
    }
    if (n === 1) out.push({ x: o.x, y: Math.round(y) });
    else
      for (let i = 0; i < n; i++)
        out.push({ x: o.x, y: Math.round(o.from + ((o.to - o.from) * (i + 0.5)) / n) });
  });
  return out;
}

function gateIn(m: ArenaMap, side: SportSide, from: number, to: number, usual: number): Gate {
  // The most divided line across this stretch.
  let d = usual;
  let best = m.openings(field.at(side, d), 20);
  let top = -Infinity;
  for (let k = from; k <= to; k += 20) {
    const list = m.openings(field.at(side, k), 20);
    if (!list.length) continue;
    const open = list.reduce((n, o) => n + o.width, 0);
    const v = Math.min(3, list.length) * 400 - open - Math.abs(k - usual) * 0.5;
    if (v > top) {
      top = v;
      d = k;
      best = list;
    }
  }
  const at = spreadOver(best, 3);
  if (!at.length) at.push(spotOn(m, side, d, MID));
  return { d, at };
}

const read = new WeakMap<ArenaMap, Reading>();

export function reading(m: ArenaMap): Reading {
  let r = read.get(m);
  if (r) return r;
  const sides = [0, 1];
  r = {
    gates: sides.map((side) => [gateIn(m, side, 400, 540, 480), gateIn(m, side, 280, 370, 320)]),
    exits: sides.map((side) => {
      const list = spreadOver(m.openings(field.at(side, CX - 30), 10), 5);
      return list.length ? list : [spotOn(m, side, CX - 30, MID)];
    }),
  };
  read.set(m, r);
  return r;
}
