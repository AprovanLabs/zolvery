// Makes valleys for From the Easel and chooses where the painter stands in each.
import {
  distanceToPath,
  generate,
  inPolygon,
  type Point,
  type Random,
  randomPoint,
  type Strength,
  scatter,
} from 'zolvery';
import { CASUAL, fits, locate, middle, SHARP } from '../../games/from-the-easel/solve';
import {
  ahead,
  apart,
  bearing,
  CANVAS,
  HILLS,
  type Hill,
  KINDS,
  type Kind,
  MAP,
  type Mark,
  overlap,
  type Puzzle,
  paint,
  paintHills,
  paintMarks,
  type Stand,
  standable,
  turn,
  type Valley,
} from '../../games/from-the-easel/valley';

interface Grade {
  marks: number;
  /** Kinds that appear twice. */
  twins: number;
  hills: number;
  /** Most degrees away from straight up the map. */
  swing: number;
  seen: [number, number];
  /** Most of one landmark's width another may cover. */
  cover: number;
  /** Least ratio between the farthest and nearest landmark seen. */
  depth: number;
  /** Whether the lake must show. */
  lake: boolean;
  /** How badly the best far-off rival spot must fit. */
  rivals: [number, number];
  /** Share of the map a casual reader finds plausible. */
  loose: [number, number];
  /** Least distance of the painter from the middle of the map. */
  out: number;
}

const GRADES: Record<Strength, Grade> = {
  easy: {
    marks: 6,
    twins: 0,
    hills: 2,
    swing: 15,
    seen: [4, 5],
    cover: 0.05,
    depth: 1.5,
    lake: true,
    rivals: [8, 99],
    loose: [0, 0.1],
    out: 0,
  },
  medium: {
    marks: 7,
    twins: 0,
    hills: 3,
    swing: 180,
    seen: [4, 5],
    cover: 0.25,
    depth: 1.6,
    lake: true,
    rivals: [6, 99],
    loose: [0, 0.12],
    out: 0,
  },
  hard: {
    marks: 8,
    twins: 3,
    hills: 3,
    swing: 180,
    seen: [3, 4],
    cover: 0.4,
    depth: 1.7,
    lake: false,
    rivals: [4, 12],
    loose: [0.04, 0.3],
    out: 90,
  },
};

const at = ([x, y]: Point) => ({ x, y });
const pt = (o: { x: number; y: number }): Point => [o.x, o.y];

/** An uneven oval of water. */
function makeLake(r: Random, up: boolean): Point[] {
  const [cx, cy] = randomPoint(r, [110, 90, MAP.w - 110, up ? 170 : MAP.h - 90]);
  const long = r.int(48, 68);
  const short = r.int(30, 40);
  const a = r.next() * Math.PI;
  const n = 8;
  const out: Point[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    const k = 0.8 + r.next() * 0.4;
    const u = Math.cos(t) * long * k;
    const w = Math.sin(t) * short * k;
    out.push([
      Math.round(cx + u * Math.cos(a) - w * Math.sin(a)),
      Math.round(cy + u * Math.sin(a) + w * Math.cos(a)),
    ]);
  }
  return out;
}

const dry = (lake: Point[], p: Point, gap: number) =>
  !inPolygon(lake, p[0], p[1]) && distanceToPath(p, lake) >= gap;

/** A valley with a lake, hills around its edge, and landmarks between. */
export function makeValley(
  r: Random,
  g: Pick<Grade, 'marks' | 'twins' | 'hills'>,
  up = false,
): Valley | null {
  const lake = makeLake(r, up);
  const hills: Hill[] = [];
  const shapes = r.shuffle(HILLS).slice(0, g.hills);
  for (const shape of shapes) {
    const rad = shape === 'peak' ? r.int(30, 36) : r.int(34, 42);
    const tall =
      shape === 'peak' ? r.int(62, 72) : shape === 'mesa' ? r.int(34, 40) : r.int(40, 48);
    const [spot] = scatter(r, 1, {
      from: (q) => randomPoint(q, [rad, rad, MAP.w - rad, up ? 120 : MAP.h - rad]),
      gap: 110,
      taken: hills.map(pt),
      tries: 60,
      // Hills keep to the rim of the valley.
      fits: (p) =>
        dry(lake, p, rad + 14) && Math.min(p[0], p[1], MAP.w - p[0], MAP.h - p[1]) < rad + 40,
    });
    if (!spot) return null;
    hills.push({ shape, ...at(spot), r: rad, tall });
  }
  const places = scatter(r, g.marks, {
    from: (q) => randomPoint(q, [26, 26, MAP.w - 26, up ? 200 : MAP.h - 26]),
    gap: 52,
    tries: 400,
    fits: (p) => dry(lake, p, 16) && hills.every((h) => apart(h, at(p)) > h.r + 18),
  });
  if (places.length < g.marks) return null;
  const kinds: Kind[] = r.shuffle(KINDS).slice(0, g.marks - g.twins);
  kinds.push(...kinds.slice(0, g.twins));
  const mixed = r.shuffle(kinds);
  const marks: Mark[] = places.map((p, i) => ({ kind: mixed[i], ...at(p) }));
  return { marks, hills, lake };
}

/** How good a view is, or null when it can't be played. */
function judge(v: Valley, s: Stand, g: Grade): number | null {
  if (v.marks.some((m) => apart(m, s) < 50)) return null;
  const marks = paintMarks(v, s);
  if (marks.length < g.seen[0] || marks.length > g.seen[1]) return null;
  let worst = 0;
  for (let i = 0; i < marks.length; i++) {
    const m = marks[i];
    if (m.d < 85 || m.d > 340) return null;
    if (m.x - m.wide / 2 < 6 || m.x + m.wide / 2 > CANVAS.w - 6) return null;
    if (m.y - m.tall < 6 || m.y > CANVAS.h - 6) return null;
    for (let j = i + 1; j < marks.length; j++) {
      const o = Math.max(overlap(m, marks[j]), overlap(marks[j], m));
      if (o > g.cover) return null;
      worst = Math.max(worst, o);
    }
  }
  const depth = marks[0].d / marks[marks.length - 1].d;
  if (depth < g.depth) return null;
  const xs = marks.map((m) => m.x);
  const spread = (Math.max(...xs) - Math.min(...xs)) / CANVAS.w;
  if (spread < 0.5) return null;

  const hills = paintHills(v, s);
  let shown = 0;
  for (const h of hills) {
    if (h.d < 150) return null;
    if (h.x > 0 && h.x < CANVAS.w) shown++;
    for (const m of marks) {
      if (m.d < h.d) continue;
      // Nothing may hide behind a hill.
      for (const u of [-0.5, 0, 0.5]) {
        const across = (m.x + u * m.wide - h.x) / (h.wide / 2);
        if (Math.abs(across) < 1.05) return null;
      }
    }
  }
  if (!shown) return null;
  // The lake stays in front of every hill.
  const c = middle(v);
  const lc = apart(s, c);
  const lo = turn(bearing(s, c) - s.facing);
  for (const h of hills)
    if (h.d < lc && Math.abs(CANVAS.w / 2 + (lo * CANVAS.w) / 80 - h.x) < h.wide / 2 + 60)
      return null;
  if (g.lake && Math.abs(lo) > 24) return null;
  if (g.twins) {
    const twice = marks.filter((m) => v.marks.filter((o) => o.kind === m.kind).length > 1);
    // At least two twinned landmarks show, and one of a kind stays to anchor the view.
    if (twice.length < 2 || twice.length === marks.length) return null;
  }
  const lean = Math.abs((Math.max(...xs) + Math.min(...xs)) / 2 - CANVAS.w / 2) / CANVAS.w;
  return (
    spread +
    Math.min(depth, 3) * 0.3 +
    shown * 0.2 -
    lean -
    worst * 0.5 +
    (Math.abs(lo) < 24 ? 0.3 : 0)
  );
}

function chooseStand(v: Valley, r: Random, g: Grade): Stand | null {
  return generate<Stand | null>(r, {
    tries: 500,
    make: (q) => {
      const p = at(randomPoint(q, [20, g.swing < 180 ? 170 : 20, MAP.w - 20, MAP.h - 20]));
      if (!standable(v, p.x, p.y, 20)) return null;
      if (apart(p, { x: MAP.w / 2, y: MAP.h / 2 }) < g.out) return null;
      const aim =
        g.swing < 180
          ? 270 + q.int(-g.swing, g.swing)
          : bearing(p, { x: MAP.w / 2, y: MAP.h / 2 }) + q.int(-50, 50);
      return { ...p, facing: ((Math.round(aim) % 360) + 360) % 360 };
    },
    playable: (s) => judge(v, s!, g) !== null,
    score: (s) => judge(v, s!, g)!,
    fallback: null,
  });
}

/** Four other places a painter might have stood, spread over the map. */
function decoys(v: Valley, s: Stand, r: Random, g: Grade): Point[] | null {
  const ok = (p: Point) =>
    standable(v, p[0], p[1], 22) &&
    v.marks.every((m) => apart(m, at(p)) > 34) &&
    (g.swing === 180 || paintMarks(v, { ...at(p), facing: s.facing }).length >= 2);
  // One decoy lies near enough to need a second look.
  const [near] = scatter(r, 1, {
    from: (q) => ahead(s, q.int(70, 100), q.int(0, 359)).map(Math.round) as Point,
    gap: 70,
    taken: [pt(s)],
    tries: 80,
    fits: ok,
  });
  if (!near) return null;
  const rest = scatter(r, 3, {
    from: (q) => randomPoint(q, [22, 22, MAP.w - 22, MAP.h - 22]),
    gap: 75,
    taken: [pt(s), near],
    tries: 300,
    fits: ok,
  });
  return rest.length < 3 ? null : r.shuffle([pt(s), near, ...rest]);
}

/** Share of the map that a casual reader finds plausible, and the best rival far away. */
export function survey(v: Valley, s: Stand) {
  const p = paint(v, s);
  const sharp = fits(v, p, SHARP, 15);
  const rival = sharp.find((f) => apart(f, s) > 90)?.miss ?? Infinity;
  const casual = fits(v, p, CASUAL, 20);
  const loose = casual.filter((f) => f.miss < casual[0].miss + 3).length / casual.length;
  return { rival, loose };
}

/** One painting of the given difficulty, or null when this try fails. */
export function makePuzzle(level: Strength, r: Random): Puzzle | null {
  const g = GRADES[level];
  const valley = makeValley(r, g, g.swing < 180);
  if (!valley) return null;
  const stand = chooseStand(valley, r, g);
  if (!stand) return null;
  const spots = decoys(valley, stand, r, g);
  if (!spots) return null;
  const { rival, loose } = survey(valley, stand);
  if (rival < g.rivals[0] || rival > g.rivals[1] || loose < g.loose[0] || loose > g.loose[1])
    return null;
  if (apart(locate(valley, paint(valley, stand)), stand) > 8) return null;
  return { valley, stand, spots };
}
