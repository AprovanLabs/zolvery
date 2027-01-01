// Builds new holes from the match seed.
import {
  alongPath,
  corridor,
  distanceToPath,
  generate,
  inPolygon,
  loopGap,
  type Point,
  type Post,
  pathLength,
  type Random,
  reachFrom,
  roundCorners,
  scatter,
} from 'zolvery';
import { COURSES, type Course, type Ground, H, type Patch, reachOf, W } from './course';

type Shape = 'straight' | 'bend' | 'offset' | 'turn' | 'field';
type Theme = 'rock' | 'bumpers' | 'pond' | 'sand' | 'ice' | 'slope' | 'island';

const NAMES: Record<Theme, string[]> = {
  rock: ['Boulder', 'Pebble', 'Granite', 'Mossy'],
  bumpers: ['Boing', 'Ricochet', 'Springy', 'Pinball'],
  pond: ['Lily', 'Duck', 'Splash', 'Willow'],
  sand: ['Sandy', 'Dune', 'Beach', 'Camel'],
  ice: ['Frosty', 'Slippery', 'Penguin', 'Glacier'],
  slope: ['Windy', 'Tumbling', 'Rolling', 'Breezy'],
  island: ['Castle', 'Forked', 'Tower', 'Hidden'],
};
const PLACES: Record<Shape, string[]> = {
  straight: ['Lane', 'Alley', 'Run'],
  bend: ['Corner', 'Bend', 'Elbow'],
  offset: ['Zigzag', 'Steps', 'Detour'],
  turn: ['Switchback', 'Horseshoe', 'Loop'],
  field: ['Meadow', 'Yard', 'Park'],
};

/** Narrowest way left for the ball. */
const ROOM = 70;
const EDGE = 36;

const whole = (p: Point): Point => [Math.round(p[0]), Math.round(p[1])];
/** A loop in whole units, without repeated points. */
const loop = (o: Point[]) => {
  const out = o.map(whole);
  return out.filter((p, i) => {
    const q = out[(i + 1) % out.length];
    return p[0] !== q[0] || p[1] !== q[1];
  });
};
const far = (a: Point, b: Point) => {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  return Math.sqrt(dx * dx + dy * dy);
};

/** The middle line of a hole and its width at each point. */
function lineOf(r: Random, shape: Shape): { mid: Point[]; wide: number[] } {
  const x0 = EDGE;
  const x1 = W - EDGE;
  const y = H / 2;
  if (shape === 'straight') {
    const a = r.int(190, 240);
    const b = r.int(330, 430);
    const m = r.int(260, 420);
    const c = b - r.int(0, 80);
    return {
      mid: [
        [x0, y],
        [m, y],
        [m + r.int(90, 150), y],
        [720, y],
        [x1, y],
      ],
      wide: [a, a, b, b, c],
    };
  }
  if (shape === 'bend') {
    const cut = r.pick([0, 0, 110, 130]);
    const a = cut ? r.int(200, 210) : r.int(210, 250);
    const low = H - EDGE - a / 2;
    const x = x1 - a / 2;
    const mid: Point[] = cut
      ? [
          [x0, low],
          [x - cut, low],
          [x, low - cut],
          [x, EDGE],
        ]
      : [
          [x0, low],
          [x, low],
          [x, EDGE],
        ];
    return { mid, wide: mid.map(() => a) };
  }
  if (shape === 'offset') {
    const a = r.int(200, 240);
    const b = r.int(220, 260);
    const y0 = H - EDGE - a / 2;
    const y1 = EDGE + b / 2;
    const m = r.int(380, 440);
    const run = r.pick([0, 140, 180]);
    return {
      mid: [
        [x0, y0],
        [m, y0],
        [m + run, y1],
        [x1, y1],
      ],
      wide: [a, a, b, b],
    };
  }
  if (shape === 'turn') {
    const a = r.int(170, 180);
    const x = x1 - a / 2 - r.int(20, 100);
    const y0 = EDGE + a / 2;
    const y1 = H - EDGE - a / 2;
    return {
      mid: [
        [x0, y0],
        [x, y0],
        [x, y1],
        [x - r.int(400, 520), y1],
      ],
      wide: [a, a, a, a],
    };
  }
  const a = r.int(200, 260);
  const b = r.int(440, 468);
  const c = r.int(240, 320);
  const m = r.int(130, 170);
  return {
    mid: [
      [x0, y],
      [m, y],
      [m + 130, y],
      [r.int(600, 660), y],
      [x1, y],
    ],
    wide: [a, a, b, b, c],
  };
}

/** A soft, uneven patch. */
function blob(r: Random, [x, y]: Point, rx: number, ry: number): Point[] {
  const ring: Point[] = [
    [1, 0],
    [0.7, 0.7],
    [0, 1],
    [-0.7, 0.7],
    [-1, 0],
    [-0.7, -0.7],
    [0, -1],
    [0.7, -0.7],
  ].map(([u, v]) => {
    const k = 1 + r.int(0, 30) / 100;
    return [x + u * rx * k, y + v * ry * k];
  });
  return loop(roundCorners(ring, 200, { steps: 2 }));
}

/** A solid island around `p`. */
function island(r: Random, [x, y]: Point, long: number, s: number): Point[] {
  const kind = r.int(0, 2);
  const ring: Point[] =
    kind === 0
      ? [
          [-long, 0],
          [0, -s],
          [long, 0],
          [0, s],
        ]
      : kind === 1
        ? [
            [-long, 0],
            [-long / 2, -s],
            [long / 2, -s],
            [long, 0],
            [long / 2, s],
            [-long / 2, s],
          ]
        : [
            [-long * 0.4, -s],
            [long * 0.4, -s],
            [long * 0.4, s],
            [-long * 0.4, s],
          ];
  return ring.map(([u, v]) => whole([x + u, y + v]));
}

function attempt(r: Random, shape: Shape, theme: Theme, name: string): Course | null {
  const { mid, wide } = lineOf(r, shape);
  const flip = r.next() < 0.5;
  const line = mid.map((p): Point => (flip ? [p[0], H - p[1]] : p));
  const raw = corridor(line, wide);
  if (loopGap(raw, 0) === 0) return null;
  const outline = loop(roundCorners(raw, r.pick([24, 40, 56]), { steps: 1 }));
  if (loopGap(outline, 0) === 0) return null;
  if (outline.some((p) => p[0] < 30 || p[1] < 30 || p[0] > W - 30 || p[1] > H - 30)) return null;
  const len = pathLength(line);
  const side = r.next() < 0.5 ? 1 : -1;
  const at = (t: number, aside = 0) => whole(alongPath(line, t, aside));
  const tee = at(70 / len);
  const cup = at(1 - r.int(85, 120) / len, r.int(-30, 30));
  const c: Course = { name, par: 2, tee, cup, outline };
  const patches: Patch[] = [];
  const patch = (kind: Ground, outline: Point[], push?: Point) =>
    patches.push(push ? { kind, outline, push } : { kind, outline });
  const t = r.int(38, 62) / 100;
  /** Room from the middle line to the nearest edge. */
  const half = (u: number) => distanceToPath(at(u), outline);

  if (theme === 'rock') {
    const rad = Math.min(r.int(30, 44), Math.floor(half(t) - ROOM + 10));
    if (rad < 22) return null;
    c.posts = [{ at: at(t, side * r.int(0, 15)), r: rad }];
    if (r.next() < 0.6) patch('sand', blob(r, at(t + 0.2, -side * half(t + 0.2) * 0.6), 60, 40));
  } else if (theme === 'bumpers') {
    const n = shape === 'field' ? r.int(4, 5) : r.int(2, 3);
    const rad = shape === 'field' ? 30 : 24;
    const spots = scatter(r, n, {
      from: (q) => at(q.int(28, 78) / 100, q.int(-160, 160)),
      gap: rad * 2 + ROOM + 10,
      fits: (p) =>
        inPolygon(outline, p[0], p[1]) &&
        distanceToPath(p, outline) > rad + ROOM - 10 &&
        far(p, tee) > 140 &&
        far(p, cup) > 110,
      tries: 80,
    });
    if (spots.length < 2) return null;
    c.bumpers = spots.map((p): Post => ({ at: p, r: rad }));
  } else if (theme === 'pond') {
    const big = shape === 'field' || shape === 'straight';
    const rx = big ? r.int(100, 150) : r.int(60, 80);
    const ry = big ? r.int(80, 120) : r.int(50, 65);
    if (shape === 'bend' || shape === 'offset') {
      // On the outside of the first turn, so the way cuts inside it.
      const out = line[2][1] > line[1][1] ? -1 : 1;
      const u = (far(line[0], line[1]) - (shape === 'bend' ? r.int(0, 60) : r.int(40, 100))) / len;
      patch('water', blob(r, at(u, out * wide[0] * 0.4), rx + 10, ry + 10));
    } else patch('water', blob(r, at(t, side * half(t) * (r.int(50, 75) / 100)), rx, ry));
  } else if (theme === 'sand') {
    patch('sand', blob(r, at(t - 0.05, side * half(t - 0.05) * 0.55), 80, 58));
    patch('sand', blob(r, at(0.72, -side * half(0.72) * 0.55), 70, 52));
  } else if (theme === 'island') {
    const p = at(t);
    const edge = half(t);
    const s = Math.min(100, edge - ROOM - 15);
    if (s < 34) return null;
    c.blocks = [island(r, p, s * (r.int(10, 15) / 10), s)];
    patch('sand', blob(r, [p[0], p[1] + side * (edge - 10)], 90, 40));
  } else {
    // A band across one stretch.
    let k = shape === 'straight' ? 2 : 0;
    if (shape === 'offset') {
      // The longest stretch.
      for (let i = 1; i < line.length - 1; i++)
        if (far(line[i], line[i + 1]) > far(line[k], line[k + 1])) k = i;
    }
    const a = line[k];
    const b = line[k + 1];
    const l = far(a, b);
    const room = (i: number) => (shape === 'straight' ? 20 : wide[i] / 2 + 20);
    const from = k === 0 ? 140 : room(k);
    const to = l - (k === line.length - 2 ? 165 : room(k + 1));
    if (to - from < 110) return null;
    const band = corridor(
      [alongPath([a, b], from / l), alongPath([a, b], to / l)],
      Math.max(wide[k], wide[k + 1]) + 40,
    ).map(whole);
    const middle = (from + to) / 2 / l;
    if (theme === 'ice') {
      patch('ice', band);
      if (shape !== 'turn' && to - from > 180)
        patch('water', blob(r, alongPath([a, b], middle, side * wide[k] * 0.45), 50, 50));
    } else {
      const ux = (b[0] - a[0]) / l;
      const uy = (b[1] - a[1]) / l;
      const push = r.int(50, 70) / 100;
      const r2 = (v: number) => Math.round(v * 100) / 100;
      patch('slope', band, [r2(-uy * side * push + ux * 0.2), r2(ux * side * push + uy * 0.2)]);
      if (to - from > 160)
        patch('sand', blob(r, alongPath([a, b], middle, side * wide[k] * 0.45), 55, 45));
    }
  }
  if (patches.length) c.patches = patches;
  return c;
}

/** Where a ball can roll from the tee with room to spare. */
const wayThrough = (c: Course) => reachFrom(reachOf(c, 26, true), c.tee);

/** How much work a hole is, or -1 when it won't play. */
function effortOf(c: Course): number {
  for (const p of c.patches ?? []) {
    const clear = (q: Point) =>
      !inPolygon(p.outline, q[0], q[1]) && distanceToPath(q, p.outline) > 40;
    if (!clear(c.tee)) return -1;
    if ((p.kind === 'water' || p.kind === 'sand') && !clear(c.cup)) return -1;
  }
  const got = wayThrough(c);
  const way = got.route(c.cup, 30);
  if (way.length < 2 || got.share < 0.95) return -1;
  // Water needs a wider way past.
  if (c.patches?.some((p) => p.kind === 'water')) {
    const safe = reachFrom(reachOf(c, 40, true), c.tee);
    if (!safe.has(c.cup, 40)) return -1;
  }
  const len = pathLength(way);
  if (len > 1400) return -1;
  // Counts only real turns.
  let turns = 0;
  for (let i = 2; i < way.length; i++) {
    const [a, b, d] = [way[i - 2], way[i - 1], way[i]];
    const dot = (b[0] - a[0]) * (d[0] - b[0]) + (b[1] - a[1]) * (d[1] - b[1]);
    turns += 1 - dot / (far(a, b) * far(b, d) || 1);
  }
  let hard = (c.bumpers?.length ?? 0) * 0.2 + (c.blocks ? 0.3 : 0) + (c.posts ? 0.2 : 0);
  for (const p of c.patches ?? []) hard += p.kind === 'sand' ? 0.15 : p.kind === 'ice' ? 0.5 : 0.4;
  const effort = len / 500 + turns * 0.6 + hard;
  return effort > 3.6 ? -1 : effort;
}

const FITS: Record<Shape, Theme[]> = {
  straight: ['rock', 'bumpers', 'pond', 'sand', 'island', 'slope'],
  bend: ['rock', 'sand', 'ice', 'slope', 'pond'],
  offset: ['sand', 'ice', 'slope', 'rock', 'pond'],
  turn: ['sand', 'slope', 'ice'],
  field: ['bumpers', 'pond', 'island', 'rock'],
};

/** `n` new holes, easiest first, mixing shapes and hazards. */
export function makeCourse(r: Random, n: number): Course[] {
  const shapes = r.shuffle(['straight', 'bend', 'offset', 'turn', 'field'] as Shape[]);
  const themes = r.shuffle([
    'rock',
    'bumpers',
    'pond',
    'sand',
    'ice',
    'slope',
    'island',
  ] as Theme[]);
  const used: Record<string, number> = {};
  const names = new Set<string>();
  const fresh = (words: string[]) => {
    const left = words.filter((w) => !names.has(w));
    const w = r.pick(left.length ? left : words);
    names.add(w);
    return w;
  };
  const spare = r.shuffle(COURSES);
  const out: { c: Course; e: number }[] = [];
  // Bounds the work of a whole course.
  let retries = 20;
  for (let i = 0; i < n; i++) {
    // Takes the least used hazard, on the least used shape that suits it.
    let shape = shapes[0];
    let theme = FITS[shape][0];
    let low = Infinity;
    for (const s of shapes)
      for (const t of themes) {
        const v = (used[t] ?? 0) * 100 + (used[s] ?? 0) * 10 + (used[s + t] ?? 0);
        if (FITS[s].includes(t) && v < low) [shape, theme, low] = [s, t, v];
      }
    for (const k of [shape, theme, shape + theme]) used[k] = (used[k] ?? 0) + 1;
    const name = `${fresh(NAMES[theme])} ${fresh(PLACES[shape])}`;
    let e = 0;
    const c = generate(r, {
      make: (q, k) => {
        if (k > 0) retries--;
        return attempt(q, shape, theme, name);
      },
      playable: (made) => {
        e = effortOf(made);
        return e >= 0;
      },
      tries: 1 + Math.max(0, Math.min(7, retries)),
      fallback: () => {
        e = spare[i].par;
        return spare[i];
      },
    });
    out.push({ c: c === spare[i] ? c : { ...c, par: e < 2.2 ? 2 : e < 3.1 ? 3 : 4 }, e });
  }
  return out.sort((a, b) => a.c.par - b.c.par || a.e - b.e).map((o) => o.c);
}
