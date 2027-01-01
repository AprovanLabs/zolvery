// Generates small illustrated landscapes with landmarks. `makeLandscape` is
// the way in: name the kinds of place the map must hold, and it returns plain
// data to keep in state. `outline` and `riverLine` give the curves to draw.
import {
  alongPath,
  distanceToPath,
  generate,
  inPolygon,
  type Point,
  type Random,
  roundCorners,
  scatter,
} from 'zolvery';

/** Width and height of every landscape. */
export const SIZE = 600;
export const RIVER_WIDTH = 34;

type Ground = 'inland' | 'shore' | 'sea' | 'islet' | 'river' | 'lake';

/** Every kind of place: where it stands and the ideas it suggests. */
export const PLACES = {
  peak: { name: 'Mountain', ground: 'inland', like: 'high wild' },
  tower: { name: 'Tower', ground: 'inland', like: 'high' },
  castle: { name: 'Castle', ground: 'inland', like: 'royal home' },
  cottage: { name: 'Cottage', ground: 'inland', like: 'home' },
  barn: { name: 'Barn', ground: 'inland', like: 'farm home' },
  windmill: { name: 'Windmill', ground: 'inland', like: 'farm wind' },
  cave: { name: 'Cave', ground: 'inland', like: 'hide' },
  ruins: { name: 'Ruins', ground: 'inland', like: 'hide old' },
  stones: { name: 'Standing stones', ground: 'inland', like: 'old magic' },
  tent: { name: 'Campsite', ground: 'inland', like: 'rest' },
  woods: { name: 'Woods', ground: 'inland', like: 'hide wild' },
  meadow: { name: 'Meadow', ground: 'inland', like: 'rest open' },
  lighthouse: { name: 'Lighthouse', ground: 'shore', like: 'high' },
  dock: { name: 'Dock', ground: 'shore', like: 'sail' },
  beach: { name: 'Beach', ground: 'shore', like: 'rest swim' },
  boat: { name: 'Sailboat', ground: 'sea', like: 'sail' },
  fish: { name: 'Fishing spot', ground: 'sea', like: 'swim fish' },
  islet: { name: 'Little island', ground: 'islet', like: 'hide away' },
  bridge: { name: 'Bridge', ground: 'river', like: 'cross' },
  lake: { name: 'Lake', ground: 'lake', like: 'swim fish' },
} as const satisfies Record<string, { name: string; ground: Ground; like: string }>;

export type PlaceKind = keyof typeof PLACES;
export const KINDS = Object.keys(PLACES) as PlaceKind[];
export const isPlace = (k: string): k is PlaceKind => Object.hasOwn(PLACES, k);

export type Shape = 'island' | 'coast' | 'bay' | 'cape' | 'twins' | 'river' | 'lakes';
const SEAS: Shape[] = ['island', 'coast', 'bay', 'cape', 'twins'];
const INLAND: Shape[] = ['river', 'lakes'];

export interface Spot {
  kind: PlaceKind;
  at: Point;
  /** For a dock, the way out to sea. For a bridge, the way across. */
  way?: Point;
}

export interface Landscape {
  shape: Shape;
  /** Corners of each landmass. Empty when land fills the map. */
  land: Point[][];
  lakes: Point[][];
  /** Middle line of the river, or empty. */
  river: Point[];
  /** The places asked for, in the order asked, then others. */
  spots: Spot[];
}

export interface LandscapeOptions {
  /** Places the map must hold. The first leads. */
  want: readonly PlaceKind[];
  /** How many places in all. Defaults to 6. */
  count?: number;
  /** Shapes to pass over when another will do. */
  unlike?: readonly Shape[];
  /** Where earlier maps led. The leading place keeps away from these. */
  away?: readonly Point[];
}

const groundOf = (k: PlaceKind): Ground => PLACES[k].ground;
const atSea = (k: PlaceKind) => ['shore', 'sea', 'islet'].includes(groundOf(k));
const inlandOnly = (k: PlaceKind) => ['river', 'lake'].includes(groundOf(k));

/** The shapes that can hold all of `want`. */
export function shapesFor(want: readonly PlaceKind[]): Shape[] {
  const sea = want.some(atSea);
  const dry = want.some(inlandOnly);
  if (sea && dry) return [];
  if (want.includes('bridge')) return ['river'];
  if (dry) return INLAND;
  if (want.includes('islet')) return ['island', 'coast', 'cape'];
  return sea ? SEAS : [...SEAS, ...INLAND];
}

export const apart = (a: Point, b: Point) => {
  const x = a[0] - b[0];
  const y = a[1] - b[1];
  return Math.sqrt(x * x + y * y);
};
const whole = (p: Point): Point => [Math.round(p[0]), Math.round(p[1])];

/** The smooth shore through a landmass's or lake's corners. */
export const outline = (corners: readonly Point[], steps = 4) =>
  roundCorners(corners, 90, { steps });
/** The smooth course of a river. */
export const riverLine = (corners: readonly Point[], steps = 4) =>
  roundCorners(corners, 80, { closed: false, steps });

// Twelve directions around a circle.
const RING: Point[] = [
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

function blob(r: Random, cx: number, cy: number, rx: number, ry: number, rough = 0.16): Point[] {
  const out: Point[] = [];
  const dent = r.int(0, 11);
  for (let i = 0; i < 12; i++) {
    let k = 1 + (r.next() * 2 - 1) * rough;
    if (i === dent) k -= rough * 1.4;
    out.push(whole([cx + RING[i][0] * rx * k, cy + RING[i][1] * ry * k]));
  }
  return out;
}

const OFF = -120;
const FAR = SIZE + 120;

interface Plan {
  land: Point[][];
  lakes: Point[][];
  river: Point[];
  /** Where an islet goes. */
  islet?: Point;
  lake?: Point;
}

/** Lays out one shape with the sea toward the bottom. */
function plan(shape: Shape, r: Random, want: readonly PlaceKind[]): Plan {
  const j = (n: number) => r.int(-n, n);
  const p: Plan = { land: [], lakes: [], river: [] };
  const islet = want.includes('islet');
  const wet = want.some(atSea);
  switch (shape) {
    case 'island': {
      if (islet) {
        p.land.push(blob(r, 250 + j(15), 250 + j(15), 215, 205, 0.12));
        p.islet = [505 + j(10), 505 + j(10)];
        // Pulls the near corner in to leave a channel.
        p.land[0][1] = [p.land[0][1][0] - 50, p.land[0][1][1] - 30];
        p.land[0][2] = [p.land[0][2][0] - 30, p.land[0][2][1] - 50];
      } else {
        const s = wet ? 205 : 235;
        p.land.push(blob(r, 300 + j(25), 300 + j(25), s + j(15), s + j(15), 0.14));
      }
      break;
    }
    case 'coast': {
      const y = islet ? 320 : wet ? 370 : 430;
      const tilt = j(60);
      const line: Point[] = [[OFF, y - tilt]];
      for (let i = 0; i <= 6; i++)
        line.push([i * 100, y + Math.round((tilt * (i - 3)) / 3) + j(35)]);
      line.push([FAR, y + tilt], [FAR, OFF], [OFF, OFF]);
      p.land.push(line);
      if (islet) p.islet = [r.int(130, 470), 505];
      break;
    }
    case 'bay': {
      const x = 300 + j(40);
      const w = 105 + j(15);
      const top = 250 + j(30);
      p.land.push([
        [OFF, OFF],
        [FAR, OFF],
        [FAR, 470 + j(30)],
        [x + w + 40, 500 + j(30)],
        [x + w, 400 + j(20)],
        [x + w - 10, top + 60],
        [x + j(20), top],
        [x - w + 10, top + 60],
        [x - w, 400 + j(20)],
        [x - w - 40, 500 + j(30)],
        [OFF, 470 + j(30)],
      ]);
      break;
    }
    case 'cape': {
      const reach = islet ? 400 : 470;
      p.land.push([
        [OFF, OFF],
        [FAR, OFF],
        [FAR, 190 + j(30)],
        [470, 230 + j(25)],
        [reach + 20, reach - 60],
        [reach, reach + 20],
        [reach - 110, reach - 40],
        [230 + j(20), 420 + j(20)],
        [150, 520],
        [OFF, 540],
      ]);
      if (islet) p.islet = [510, 510];
      break;
    }
    case 'twins': {
      p.land.push(blob(r, 175 + j(15), 180 + j(15), 150, 140, 0.1));
      p.land.push(blob(r, 425 + j(15), 425 + j(15), 150, 135, 0.1));
      break;
    }
    case 'river': {
      const lake = want.includes('lake');
      const x = lake ? 400 + j(20) : 300 + j(50);
      const bend = (r.next() < 0.5 ? 1 : -1) * r.int(50, 80);
      p.river = [
        [x + j(40), -40],
        [x + bend, 150 + j(20)],
        [x - bend, 320 + j(20)],
        [x + bend / 2, 470 + j(20)],
        [x + j(40), 640],
      ].map((q) => whole(q as Point));
      if (lake) {
        p.lake = [140 + j(10), r.int(160, 440)];
        p.lakes.push(blob(r, p.lake[0], p.lake[1], 85, 100, 0.12));
      }
      break;
    }
    case 'lakes': {
      p.lake = [r.int(170, 260), r.int(170, 260)];
      p.lakes.push(blob(r, p.lake[0], p.lake[1], 120, 95, 0.14));
      if (r.next() < 0.6) p.lakes.push(blob(r, 450 + j(20), 460 + j(20), 60, 50, 0.12));
      break;
    }
  }
  return p;
}

/** One of the eight ways to turn and mirror a square. */
function turner(t: number) {
  const way = ([x, y]: Point): Point => {
    let a = t & 4 ? -x : x;
    let b = y;
    for (let i = 0; i < (t & 3); i++) [a, b] = [-b, a];
    return [a, b];
  };
  const at = ([x, y]: Point): Point => {
    const [a, b] = way([x - SIZE / 2, y - SIZE / 2]);
    return [a + SIZE / 2, b + SIZE / 2];
  };
  return { at, way };
}

const MARGIN = 68;
const inside = ([x, y]: Point, m = MARGIN) => x >= m && y >= m && x <= SIZE - m && y <= SIZE - m;

interface Field {
  dry(p: Point): boolean;
  /** Distance to the nearest shore, lake edge, or river bank. */
  edge(p: Point): number;
}

function fieldOf(land: Point[][], lakes: Point[][], river: Point[]): Field {
  return {
    dry: ([x, y]) =>
      (!land.length || land.some((o) => inPolygon(o, x, y))) &&
      !lakes.some((o) => inPolygon(o, x, y)) &&
      (!river.length || distanceToPath([x, y], river, false) > RIVER_WIDTH / 2),
    edge(p) {
      let d = river.length ? distanceToPath(p, river, false) - RIVER_WIDTH / 2 : Infinity;
      for (const o of land) d = Math.min(d, distanceToPath(p, o));
      for (const o of lakes) d = Math.min(d, distanceToPath(p, o));
      return d;
    },
  };
}

interface Site {
  at: Point;
  dry: boolean;
  edge: number;
  way?: Point;
}

const ROOM: Partial<Record<PlaceKind, number>> = { woods: 62, meadow: 50, peak: 48, castle: 46 };

/** Places along each shore, set `back` units inland, facing the sea. */
function shores(land: Point[][], back: number): Site[] {
  const out: Site[] = [];
  for (const o of land) {
    const loop = [...o, o[0]];
    for (let i = 0; i < 40; i++) {
      const s = i / 40;
      const c = alongPath(loop, s);
      if (!inside(c, 50)) continue;
      let q = alongPath(loop, s, back);
      let w: Point = [c[0] - q[0], c[1] - q[1]];
      if (!inPolygon(o, q[0], q[1])) {
        q = alongPath(loop, s, -back);
        w = [c[0] - q[0], c[1] - q[1]];
      }
      if (!inside(q, 55)) continue;
      out.push({ at: whole(q), dry: true, edge: back, way: whole([w[0] * 4, w[1] * 4]) });
    }
  }
  return out;
}

const likes = (k: PlaceKind) => PLACES[k].like.split(' ');
const alike = (a: PlaceKind, b: PlaceKind) => likes(a).some((l) => likes(b).includes(l));

const ORDER: Ground[] = ['lake', 'islet', 'river', 'sea', 'shore', 'inland'];

function attempt(r: Random, shape: Shape, o: LandscapeOptions, gap: number): Landscape | null {
  const p = plan(shape, r, o.want);
  const t = turner(r.int(0, 7));
  const land = p.land.map((c) => c.map(t.at));
  const lakes = p.lakes.map((c) => c.map(t.at));
  const river = p.river.map(t.at);
  const smooth = land.map((c) => outline(c, 2));
  const course = river.length ? riverLine(river, 2) : [];
  const f = fieldOf(
    smooth,
    lakes.map((c) => outline(c, 2)),
    course,
  );

  const sites: Site[] = [];
  for (let y = MARGIN; y <= SIZE - MARGIN; y += 34)
    for (let x = MARGIN; x <= SIZE - MARGIN; x += 34) {
      const at: Point = [x + r.int(-8, 8), y + r.int(-8, 8)];
      sites.push({ at, dry: f.dry(at), edge: f.edge(at) });
    }
  const coast = shores(smooth, 26);

  const chosen: Spot[] = [];
  const clear = (at: Point, g: number) => {
    let d = Infinity;
    for (const s of chosen) d = Math.min(d, apart(at, s.at));
    return d >= g ? d : -1;
  };
  /** The best of a few random sites that fit, favoring room and fresh ground. */
  const choose = (kind: PlaceKind, from: Site[], g: number, lead: boolean): boolean => {
    const fit = from.filter((s) => clear(s.at, g) >= 0);
    if (!fit.length) return false;
    let best = fit[0];
    let top = -Infinity;
    for (let i = 0; i < 10; i++) {
      const s = r.pick(fit);
      let v = Math.min(clear(s.at, g), 280);
      if (lead) for (const a of o.away ?? []) v += Math.min(apart(s.at, a), 320);
      if (v > top) {
        top = v;
        best = s;
      }
    }
    const spot: Spot = { kind, at: best.at };
    if (best.way && (kind === 'dock' || kind === 'bridge')) spot.way = best.way;
    chosen.push(spot);
    return true;
  };
  const sitesFor = (kind: PlaceKind): Site[] => {
    switch (groundOf(kind)) {
      case 'inland':
        return sites.filter((s) => s.dry && s.edge >= (ROOM[kind] ?? 42));
      case 'sea':
        return sites.filter((s) => !s.dry && s.edge >= 48);
      case 'shore':
        return kind === 'dock'
          ? coast.filter((s) => inside([s.at[0] + s.way![0] * 0.8, s.at[1] + s.way![1] * 0.8], 20))
          : coast;
      case 'river': {
        const out: Site[] = [];
        for (let i = 2; i <= 18; i++) {
          const c = alongPath(course, i / 20);
          const q = alongPath(course, i / 20, 25);
          if (inside(c, 90))
            out.push({
              at: whole(c),
              dry: false,
              edge: 0,
              way: whole([(q[0] - c[0]) * 4, (q[1] - c[1]) * 4]),
            });
        }
        return out;
      }
      case 'lake':
        return p.lake ? [{ at: t.at(p.lake), dry: false, edge: 0 }] : [];
      case 'islet':
        return p.islet && f.edge(t.at(p.islet)) > 70 && !f.dry(t.at(p.islet))
          ? [{ at: t.at(p.islet), dry: false, edge: 0 }]
          : [];
    }
  };

  const order = o.want
    .map((kind, i) => ({ kind, i }))
    .sort((a, b) => ORDER.indexOf(groundOf(a.kind)) - ORDER.indexOf(groundOf(b.kind)));
  const placed: Spot[] = [];
  for (const { kind, i } of order) {
    if (!choose(kind, sitesFor(kind), gap, i === 0)) return null;
    placed[i] = chosen[chosen.length - 1];
  }

  // Others fill the map without offering a near twin of a wanted place.
  const count = o.count ?? 6;
  const spare = r.shuffle(
    KINDS.filter((k) => {
      const g = groundOf(k);
      if (g !== 'inland' && !(smooth.length && (g === 'shore' || g === 'sea'))) return false;
      return !o.want.some((w) => w === k || alike(w, k));
    }),
  );
  // Woods and open ground give the land some texture.
  spare.sort((a, b) => +(b === 'woods') - +(a === 'woods'));
  let wet = o.want.filter((k) => groundOf(k) === 'sea').length;
  for (const kind of spare) {
    if (chosen.length >= count) break;
    const sea = groundOf(kind) === 'sea';
    if (sea && wet >= 1) continue;
    if (choose(kind, sitesFor(kind), 120, false) && sea) wet++;
  }

  if (p.islet) {
    const [x, y] = t.at(p.islet);
    land.push(blob(r, x, y, 58, 50, 0.08));
  }
  return { shape, land, lakes, river, spots: [...placed, ...chosen.slice(o.want.length)] };
}

/** A fixed map for when nothing generated fits. */
function fallback(r: Random, want: readonly PlaceKind[]): Landscape {
  const shape = shapesFor(want)[0] ?? 'coast';
  const sea = SEAS.includes(shape);
  const m: Landscape = sea
    ? {
        shape: 'coast',
        land: [
          [
            [OFF, 360],
            [200, 340],
            [400, 370],
            [FAR, 350],
            [FAR, OFF],
            [OFF, OFF],
          ],
        ],
        lakes: [],
        river: [],
        spots: [],
      }
    : {
        shape: 'river',
        land: [],
        lakes: [blob(r, 140, 170, 85, 95, 0)],
        river: [
          [400, -40],
          [420, 300],
          [400, 640],
        ],
        spots: [],
      };
  const free: Record<Ground, Point[]> = {
    inland: sea
      ? [
          [110, 110],
          [300, 120],
          [490, 110],
          [200, 250],
          [400, 250],
        ]
      : [
          [140, 420],
          [290, 300],
          [520, 150],
          [520, 450],
          [280, 500],
        ],
    shore: [
      [100, 325],
      [300, 330],
      [500, 335],
    ],
    sea: [
      [110, 480],
      [490, 480],
    ],
    islet: [[300, 490]],
    river: [[420, 300]],
    lake: [[140, 170]],
  };
  for (const kind of want) {
    const g = groundOf(kind);
    const at = free[g].shift() ?? free.inland.shift() ?? [300, 300];
    const spot: Spot = { kind, at };
    if (kind === 'dock') spot.way = [0, 100];
    if (kind === 'bridge') spot.way = [100, 0];
    if (kind === 'islet') m.land.push(blob(r, at[0], at[1], 50, 44, 0));
    m.spots.push(spot);
  }
  const extra = scatter(r, 2, {
    from: free.inland,
    gap: 100,
    taken: m.spots.map((s) => s.at),
  });
  const spare = KINDS.filter(
    (k) => groundOf(k) === 'inland' && !want.some((w) => w === k || alike(w, k)),
  );
  extra.forEach((at, i) => {
    if (spare[i]) m.spots.push({ kind: spare[i], at });
  });
  return m;
}

/** Makes a landscape holding every place in `want`, spread apart. */
export function makeLandscape(r: Random, o: LandscapeOptions): Landscape {
  const all = shapesFor(o.want);
  const fresh = all.filter((s) => !o.unlike?.includes(s));
  const shapes = fresh.length ? fresh : all;
  const first = r.int(0, Math.max(0, shapes.length - 1));
  return generate(r, {
    tries: 8,
    // Gives the first shape a few tries before moving to another.
    make: (rand, i) =>
      shapes.length
        ? attempt(rand, shapes[(first + (i >> 1)) % shapes.length], o, i < 4 ? 190 : 140)
        : null,
    fallback: () => fallback(r, o.want),
  });
}

/** The place nearest `at`, within `reach`. */
export function nearestSpot(m: Landscape, at: Point, reach = 70): Spot | null {
  let best: Spot | null = null;
  let d = reach;
  for (const s of m.spots) {
    const e = apart(s.at, at);
    if (e <= d) {
      d = e;
      best = s;
    }
  }
  return best;
}
