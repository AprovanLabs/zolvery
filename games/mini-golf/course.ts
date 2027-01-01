// What a hole is made of, and the nine classic holes. Each is played from left
// to right inside 900 by 540.
import {
  type Arena,
  arena,
  outlineWalls,
  type Point,
  type Post,
  type ReachGround,
  type Zone,
} from 'zolvery';

export const W = 900;
export const H = 540;
export const R = 11;
export const CUP = 17;

export type Ground = 'sand' | 'water' | 'ice' | 'slope';
export interface Patch {
  kind: Ground;
  outline: Point[];
  push?: Point;
}

export interface Course {
  name: string;
  par: number;
  tee: Point;
  cup: Point;
  outline: Point[];
  /** Solid islands inside the outline. */
  blocks?: Point[][];
  posts?: Post[];
  /** Bouncy bumpers. */
  bumpers?: Post[];
  patches?: Patch[];
}

const rect = (x: number, y: number, w: number, h: number): Point[] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];
/** A rounded patch. */
const blob = (x: number, y: number, rx: number, ry: number): Point[] => {
  const ring: Point[] = [
    [1, 0],
    [0.866, 0.5],
    [0.5, 0.866],
    [0, 1],
    [-0.5, 0.866],
    [-0.866, 0.5],
    [-1, 0],
    [-0.866, -0.5],
    [-0.5, -0.866],
    [0, -1],
    [0.5, -0.866],
    [0.866, -0.5],
  ];
  return ring.map(([a, b]) => [Math.round(x + a * rx), Math.round(y + b * ry)]);
};
const sand = (x: number, y: number, rx: number, ry: number): Patch => ({
  kind: 'sand',
  outline: blob(x, y, rx, ry),
});
const pond = (x: number, y: number, rx: number, ry: number): Patch => ({
  kind: 'water',
  outline: blob(x, y, rx, ry),
});
const slope = (outline: Point[], push: Point): Patch => ({ kind: 'slope', outline, push });
const post = (x: number, y: number, r: number): Post => ({ at: [x, y], r });

export const COURSES: Course[] = [
  {
    name: 'Front Gate',
    par: 2,
    tee: [110, 270],
    cup: [760, 270],
    outline: [
      [40, 170],
      [560, 170],
      [640, 110],
      [800, 110],
      [860, 170],
      [860, 370],
      [800, 430],
      [640, 430],
      [560, 370],
      [40, 370],
    ],
    posts: [post(450, 270, 40)],
  },
  {
    name: 'Dogleg',
    par: 2,
    tee: [110, 410],
    cup: [740, 130],
    outline: [
      [40, 320],
      [560, 320],
      [620, 260],
      [620, 40],
      [860, 40],
      [860, 400],
      [760, 500],
      [40, 500],
    ],
    patches: [sand(700, 260, 60, 38)],
  },
  {
    name: 'Zigzag',
    par: 2,
    tee: [110, 400],
    cup: [790, 140],
    outline: [
      [40, 300],
      [300, 300],
      [300, 170],
      [560, 170],
      [560, 40],
      [860, 40],
      [860, 240],
      [700, 240],
      [700, 370],
      [440, 370],
      [440, 500],
      [40, 500],
    ],
    patches: [sand(500, 270, 70, 45)],
  },
  {
    name: 'Bumpers',
    par: 3,
    tee: [100, 270],
    cup: [800, 270],
    outline: [
      [40, 200],
      [220, 200],
      [300, 60],
      [660, 60],
      [740, 170],
      [860, 170],
      [860, 370],
      [740, 370],
      [660, 480],
      [300, 480],
      [220, 340],
      [40, 340],
    ],
    bumpers: [
      post(370, 270, 34),
      post(470, 150, 34),
      post(470, 390, 34),
      post(570, 270, 34),
      post(700, 200, 22),
      post(700, 340, 22),
    ],
  },
  {
    name: 'Lily Pond',
    par: 3,
    tee: [110, 400],
    cup: [790, 400],
    outline: [
      [40, 160],
      [160, 60],
      [740, 60],
      [860, 160],
      [860, 380],
      [820, 480],
      [80, 480],
      [40, 380],
    ],
    patches: [pond(450, 390, 180, 140)],
  },
  {
    name: 'Hillside',
    par: 2,
    tee: [110, 410],
    cup: [780, 150],
    outline: [
      [40, 320],
      [300, 320],
      [480, 60],
      [860, 60],
      [860, 300],
      [620, 300],
      [440, 500],
      [40, 500],
    ],
    patches: [slope(rect(300, 40, 340, 480), [0.3, 0.8]), pond(560, 380, 60, 50)],
  },
  {
    name: 'Switchback',
    par: 4,
    tee: [110, 130],
    cup: [150, 400],
    outline: [
      [40, 50],
      [760, 50],
      [860, 150],
      [860, 390],
      [760, 490],
      [40, 490],
      [40, 310],
      [580, 310],
      [620, 270],
      [580, 230],
      [40, 230],
    ],
    patches: [sand(380, 400, 60, 40)],
  },
  {
    name: 'Ice Rink',
    par: 3,
    tee: [140, 430],
    cup: [760, 420],
    outline: [
      [40, 120],
      [120, 40],
      [780, 40],
      [860, 120],
      [860, 500],
      [640, 500],
      [640, 280],
      [260, 280],
      [260, 500],
      [40, 500],
    ],
    patches: [{ kind: 'ice', outline: rect(260, 40, 380, 240) }, pond(450, 160, 70, 55)],
  },
  {
    name: 'Castle',
    par: 3,
    tee: [100, 270],
    cup: [740, 270],
    outline: [
      [40, 180],
      [180, 40],
      [760, 40],
      [860, 140],
      [860, 400],
      [760, 500],
      [180, 500],
      [40, 360],
    ],
    blocks: [
      [
        [320, 270],
        [420, 170],
        [520, 270],
        [420, 370],
      ],
      [
        [600, 180],
        [624, 180],
        [624, 360],
        [600, 360],
      ],
    ],
    bumpers: [post(700, 150, 20), post(700, 390, 20)],
    patches: [pond(420, 80, 90, 32), sand(420, 450, 100, 36)],
  },
];

const zone = (p: Patch): Zone =>
  p.kind === 'water'
    ? { outline: p.outline, out: true }
    : p.kind === 'sand'
      ? { outline: p.outline, drag: 3.5 }
      : p.kind === 'ice'
        ? { outline: p.outline, drag: 0.35 }
        : { outline: p.outline, push: p.push };

/** What a body of `radius` can cross on a course, for `reachFrom`. `dry` keeps it out of water. */
export function reachOf(c: Course, radius: number, dry: boolean): ReachGround {
  const of = (kind: Ground) => (c.patches ?? []).filter((p) => p.kind === kind);
  return {
    outline: c.outline,
    blocks: [...(c.blocks ?? []), ...(dry ? of('water').map((p) => p.outline) : [])],
    slow: of('sand').map((p) => ({ outline: p.outline, cost: 2 })),
    posts: [...(c.posts ?? []), ...(c.bumpers ?? [])],
    radius,
    cell: 20,
  };
}

function arenaOf(c: Course): Arena {
  return arena({
    width: W,
    height: H,
    radius: R,
    reach: 1500,
    glide: 4.5,
    cushion: 0.7,
    edges: 'none',
    walls: [c.outline, ...(c.blocks ?? [])].flatMap((o) => outlineWalls(o)),
    posts: [...(c.posts ?? []), ...(c.bumpers ?? []).map((b) => ({ ...b, bounce: 1.15 }))],
    holes: [{ at: c.cup, r: CUP, limit: 0.36 }],
    zones: (c.patches ?? []).map(zone),
  });
}

/** Remembers what `make` builds for the last few courses, which arrive as fresh copies. */
export function perCourse<T>(make: (c: Course) => T): (c: Course) => T {
  const kept = new Map<string, T>();
  const seen = new WeakMap<Course, T>();
  return (c) => {
    let v = seen.get(c);
    if (v !== undefined) return v;
    const key = JSON.stringify(c);
    v = kept.get(key);
    if (v === undefined) {
      v = make(c);
      if (kept.size >= 24) kept.clear();
      kept.set(key, v);
    }
    seen.set(c, v);
    return v;
  };
}

/** The arena of a course, built on first use. */
export const ground = perCourse(arenaOf);
