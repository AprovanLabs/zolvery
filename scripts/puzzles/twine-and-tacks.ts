// Builds the days of Twine and Tacks: a subject, three tacks, and eight
// example drawings in different hands that each pass through the tacks.
import { encodeDrawing, type Random } from 'zolvery';
import { type Day, readDay, SIDE, type Tack } from '../../games/twine-and-tacks/twine';
import { simplify } from '../../packages/kit/src/ui/ink';
import { dayKey, seeded, writeData } from './trivia/wiki';
import { ART } from './twine-and-tacks-art';
import { draw, type Pt, type Style, smooth } from './twine-and-tacks-pen';

const MID = SIDE / 2;
const EDGE = 14;
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const between = (r: Random, a: number, b: number) => a + (b - a) * r.next();

interface Pose {
  flip: number;
  sx: number;
  sy: number;
  turn: number;
  dx: number;
  dy: number;
}

function box(p: Pt[]) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { x, y } of p) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
}

/** Centers a drawing on the origin, about 220 units across. */
function centered(p: Pt[]): Pt[] {
  const b = box(p);
  const k = 225 / Math.max(b.w, b.h);
  return p.map((q) => ({ x: (q.x - b.cx) * k, y: (q.y - b.cy) * k }));
}

function posed(p: Pt[], o: Pose): Pt[] {
  const c = Math.cos(o.turn);
  const s = Math.sin(o.turn);
  return p.map(({ x, y }) => {
    const u = x * o.flip * o.sx;
    const v = y * o.sy;
    return { x: MID + o.dx + u * c - v * s, y: MID + o.dy + u * s + v * c };
  });
}

function inside(p: Pt[], edge = EDGE) {
  return p.every((q) => q.x >= edge && q.y >= edge && q.x <= SIDE - edge && q.y <= SIDE - edge);
}

function nearest(p: Pt[], t: Pt) {
  let at = 0;
  let d = Infinity;
  for (let i = 0; i < p.length; i++) {
    const e = (p[i].x - t.x) ** 2 + (p[i].y - t.y) ** 2;
    if (e < d) {
      d = e;
      at = i;
    }
  }
  return { at, d: Math.sqrt(d) };
}

const thin = (p: Pt[], n = 90) => {
  const k = Math.max(1, Math.floor(p.length / n));
  return p.filter((_, i) => i % k === 0);
};

/** How each of the first four hands tends to draw. */
function hand(i: number, r: Random): Pose {
  const side = r.int(0, 1) ? 1 : -1;
  const base = { flip: 1, sx: 1, sy: 1, turn: 0, dx: 0, dy: 0 };
  if (i === 0)
    return {
      ...base,
      turn: between(r, -0.06, 0.06),
      dx: between(r, -10, 10),
      dy: between(r, -10, 10),
    };
  if (i === 1) return { ...base, flip: side, turn: between(r, -0.1, 0.1) };
  if (i === 2) {
    const wide = r.int(0, 1);
    return { ...base, flip: -1, sx: wide ? 1.12 : 0.86, sy: wide ? 0.88 : 1.1, turn: side * 0.08 };
  }
  return { ...base, flip: -side, sx: 0.95, sy: 0.95, turn: side * between(r, 0.16, 0.24) };
}

const PULL = 22;

function fitCost(p: Pt[], tacks: Pt[]) {
  let cost = 0;
  for (const t of tacks) {
    const d = nearest(p, t).d;
    cost += d <= 6 ? 0 : Math.min(d, 60) + (d > PULL ? 40 : 0);
  }
  return cost;
}

function fit(p: Pt[], start: Pose, tacks: Pt[], r: Random, tries: number) {
  const few = thin(p);
  const weigh = (o: Pose) => {
    const q = posed(few, o);
    if (!inside(q, EDGE + 4)) return Infinity;
    const drift =
      Math.abs(o.turn - start.turn) * 60 +
      (Math.abs(o.sx - start.sx) + Math.abs(o.sy - start.sy)) * 80 +
      (o.flip === start.flip ? 0 : 8) +
      Math.hypot(o.dx, o.dy) * 0.3;
    return fitCost(q, tacks) + drift;
  };
  let best = start;
  let low = weigh(start);
  for (let i = 0; i < tries; i++) {
    const o: Pose =
      i < tries / 2
        ? {
            flip: r.int(0, 2) ? start.flip : -start.flip,
            sx: start.sx * between(r, 0.85, 1.1),
            sy: start.sy * between(r, 0.85, 1.1),
            turn: start.turn + between(r, -0.2, 0.2),
            dx: between(r, -35, 35),
            dy: between(r, -35, 35),
          }
        : {
            flip: best.flip,
            sx: best.sx * between(r, 0.95, 1.05),
            sy: best.sy * between(r, 0.95, 1.05),
            turn: best.turn + between(r, -0.06, 0.06),
            dx: best.dx + between(r, -8, 8),
            dy: best.dy + between(r, -8, 8),
          };
    const c = weigh(o);
    if (c < low) [best, low] = [o, c];
  }
  return { pose: best, cost: low };
}

/** Three well spread tacks in a triangle. Narrow drawings leave the third off the line. */
function pickTacks(p: Pt[], r: Random): Pt[] | null {
  // Tacks sit toward the outside, where they hide fewer details.
  const b = box(p);
  const ok = thin(p, 240).filter(
    (q) => inside([q], 44) && Math.hypot((q.x - b.cx) / (b.w / 2), (q.y - b.cy) / (b.h / 2)) > 0.62,
  );
  if (ok.length < 10) return null;
  for (let i = 0; i < 600; i++) {
    const free = { x: r.int(60, SIDE - 60), y: r.int(60, SIDE - 60) };
    const t = [r.pick(ok), r.pick(ok), i < 200 ? r.pick(ok) : free];
    if (i >= 200 && nearest(ok, free).d > 70) continue;
    const [a, b, c] = t;
    if (Math.min(dist(a, b), dist(b, c), dist(a, c)) < 105) continue;
    const area = Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) / 2;
    if (area < 4500) continue;
    return t.map((q) => ({ x: Math.round(q.x), y: Math.round(q.y) }));
  }
  return null;
}

/** A gentle unsteadiness, the same wherever the line passes twice. */
function wobble(p: Pt[], r: Random, amp: number): Pt[] {
  const ph = [0, 1, 2, 3].map(() => r.next() * 6.3);
  return p.map(({ x, y }) => ({
    x: x + amp * (Math.sin(y / 38 + ph[0]) + 0.5 * Math.sin(x / 23 + ph[1])),
    y: y + amp * (Math.sin(x / 41 + ph[2]) + 0.5 * Math.sin(y / 21 + ph[3])),
  }));
}

/** Bends the neighborhood of the line onto a tack. */
function pull(p: Pt[], t: Pt): Pt[] {
  const { at, d } = nearest(p, t);
  const a = p[at];
  const dx = t.x - a.x;
  const dy = t.y - a.y;
  const reach = Math.max(36, d * 3.2);
  return p.map((q) => {
    const e = dist(q, a) / reach;
    if (e >= 1) return q;
    const w = (1 - e * e) ** 2;
    return { x: q.x + dx * w, y: q.y + dy * w };
  });
}

const keep = (q: Pt): Pt => ({
  x: Math.max(EDGE, Math.min(SIDE - EDGE, q.x)),
  y: Math.max(EDGE, Math.min(SIDE - EDGE, q.y)),
});

/** A curl of twine that reaches out to a far tack. */
function reachOut(p: Pt[], t: Pt, r: Random): Pt[] {
  const head = p[0];
  const tail = p[p.length - 1];
  const near = nearest(p, t);
  const end = dist(head, t) < dist(tail, t) ? head : tail;
  const side = r.int(0, 1) ? 1 : -1;
  const bow = (a: Pt, b: Pt, k: number): Pt => ({
    x: (a.x + b.x) / 2 - (b.y - a.y) * k,
    y: (a.y + b.y) / 2 + (b.x - a.x) * k,
  });
  if (dist(end, t) < near.d * 2.5 + 40) {
    const d = dist(end, t) || 1;
    const ux = (t.x - end.x) / d;
    const uy = (t.y - end.y) / d;
    const past = keep({ x: t.x + ux * 16 - uy * 10 * side, y: t.y + uy * 16 + ux * 10 * side });
    const curl = keep({ x: past.x - uy * 12 * side - ux * 8, y: past.y + ux * 12 * side - uy * 8 });
    const ext = smooth([end, keep(bow(end, t, 0.18 * side)), t, past, curl], 3).slice(1);
    return end === tail ? [...p, ...ext] : [...ext.reverse(), ...p];
  }
  const a = p[near.at];
  const loop = smooth([a, keep(bow(a, t, 0.12 * side)), t, a], 3);
  return [...p.slice(0, near.at), ...loop, ...p.slice(near.at + 1)];
}

function tie(p: Pt[], tacks: Pt[], r: Random): Pt[] {
  let q = p;
  for (const t of tacks) if (nearest(q, t).d > PULL) q = reachOut(q, t, r);
  for (let i = 0; i < 3; i++) for (const t of tacks) q = pull(q, t);
  return q.map(keep);
}

function pack(p: Pt[]) {
  const flat = p.flatMap((q) => [q.x, q.y]);
  for (let slack = 0.8; ; slack += 0.4) {
    const d = encodeDrawing({
      width: SIDE,
      height: SIDE,
      strokes: [{ points: simplify(flat, slack) }],
    });
    if (d.length <= 1400) return d;
  }
}

/** Reshapes a centered drawing: wider at one end, leaning, bowed, or swollen in the middle. */
function warp(p: Pt[], r: Random, k: number, bulge: number): Pt[] {
  const taper = between(r, -1, 1) * 0.26 * k;
  const lean = between(r, -1, 1) * 0.14 * k;
  const bow = between(r, -1, 1) * 12 * k;
  return p.map(({ x, y }) => {
    const v = y / 112;
    const swell = 1 + bulge * Math.max(0, 1 - (x * x + y * y) / 16000);
    return { x: (x * (1 + taper * v) + lean * y + bow * (1 - v * v)) * swell, y: y * swell };
  });
}

/** Later hands, each with a manner of its own, so the same art reads as another person's. */
const LATER: { style: Style; warp: number; bulge: number; shake: number; sx: number; sy: number }[] =
  [
    // Round and soft.
    { style: { soft: true, loops: 1.3 }, warp: 0.8, bulge: 0, shake: 1.6, sx: 1.05, sy: 0.95 },
    // Cut into facets.
    { style: { faceted: true, drop: 12 }, warp: 0.5, bulge: 0, shake: 0.8, sx: 0.95, sy: 1 },
    // Swollen in the middle, like a caricature.
    { style: { loops: 1.2 }, warp: 0.6, bulge: 0.4, shake: 1.4, sx: 0.92, sy: 1.02 },
    // Hurried, with shortcuts.
    {
      style: { direct: true, drop: 16, loops: 1.4 },
      warp: 1,
      bulge: -0.15,
      shake: 3.6,
      sx: 0.95,
      sy: 0.92,
    },
  ];

async function makeDay(subject: string, art: string[]): Promise<Day> {
  const r = await seeded('twine-and-tacks', subject);
  const lines = [0, 1, 2, 3].map((i) => centered(draw(art[i % art.length], Math.floor(i / 2))));
  const hands = lines.map((_, i) => hand(i, r));
  const first = posed(lines[0], hands[0]);
  let best: Pt[] | null = null;
  let low = Infinity;
  for (let i = 0; i < 30; i++) {
    const t = pickTacks(first, r);
    if (!t) continue;
    const cost = [1, 2, 3].reduce((n, k) => n + fit(lines[k], hands[k], t, r, 60).cost, 0);
    if (cost < low) [best, low] = [t, cost];
  }
  if (!best) throw new Error(`No room for tacks on ${subject}`);
  const tacks = best;
  const examples = lines.map((l, i) => {
    const pose = i === 0 ? hands[0] : fit(l, hands[i], tacks, r, 500).pose;
    return pack(tie(wobble(posed(l, pose), r, [1.2, 2, 2.6, 2.2][i]), tacks, r));
  });
  const more = await seeded('twine-and-tacks', subject, 'more');
  LATER.forEach((h, i) => {
    const l = centered(
      warp(centered(draw(art[(i + 1) % art.length], (i >> 1) + 1, h.style)), more, h.warp, h.bulge),
    );
    const start: Pose = {
      flip: more.int(0, 1) ? 1 : -1,
      sx: h.sx,
      sy: h.sy,
      turn: between(more, -0.16, 0.16),
      dx: 0,
      dy: 0,
    };
    const q = wobble(posed(l, fit(l, start, tacks, more, 500).pose), more, h.shake);
    examples.push(pack(tie(q, tacks, more)));
  });
  return readDay({ subject, tacks: tacks.map((t): Tack => [t.x, t.y]), examples });
}

const order = (await seeded('twine-and-tacks', 'order')).shuffle(Object.keys(ART));
const files: Record<string, Day> = {};
for (const [i, subject] of order.entries()) files[dayKey(i)] = await makeDay(subject, ART[subject]);
writeData('twine-and-tacks', files);
