// Islands cut into regions. An island is stored as one point per region, and
// `regionMap` rebuilds the same shapes and borders from those points.
// `makeRegions` and `spreadTerrain` generate new ones.
import {
  distanceToPath,
  flood,
  generate,
  inPolygon,
  type Point,
  type Random,
  randomLoop,
  randomPoint,
  roundCorners,
  scatter,
} from 'zolvery';

/** Coordinates of stored points run from 0 to this. */
export const SPAN = 91;

export interface Region {
  /** The outline, clockwise on screen. Neighbors share exact corners. */
  outline: Point[];
  /** The point deepest inside, for a label. */
  center: Point;
  /** Distance from `center` to the nearest edge. */
  room: number;
  area: number;
}

export interface Border {
  a: number;
  /** The region on the other side, or -1 for the sea. */
  b: number;
  from: Point;
  to: Point;
}

export interface RegionMap {
  regions: Region[];
  borders: Border[];
  neighbors: number[][];
}

const far = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

const AROUND: Point[] = Array.from({ length: 16 }, (_, k) => [
  Math.cos((k * Math.PI) / 8),
  Math.sin((k * Math.PI) / 8),
]);

/** The usual distance between neighboring points. */
function spacing(points: readonly Point[]): number {
  let sum = 0;
  for (const p of points) {
    let near = Infinity;
    for (const q of points) if (q !== p) near = Math.min(near, far(p, q));
    sum += near;
  }
  return sum / points.length;
}

/** Points out at sea that hold the coast in around the land. */
function seaAround(points: readonly Point[], gap: number): Point[] {
  const sea: Point[] = [];
  const reach = gap * 1.45;
  const clear = gap * 1.3;
  points.forEach((p, i) => {
    for (let k = 0; k < 16; k += 2) {
      const d = AROUND[(k + (i % 2)) % 16];
      const s: Point = [p[0] + d[0] * reach, p[1] + d[1] * reach];
      if (points.some((q) => far(q, s) < clear)) continue;
      if (sea.some((q) => far(q, s) < gap * 0.7)) continue;
      sea.push(s);
    }
  });
  return sea;
}

interface Corner {
  p: Point;
  /** The site across the edge that starts here. */
  across: number;
}

/** The ground nearer to site `i` than to any other. */
function cellOf(sites: readonly Point[], i: number): Corner[] {
  const [x, y] = sites[i];
  const R = 200;
  let cell: Corner[] = [
    [-R, -R],
    [R, -R],
    [R, R],
    [-R, R],
  ].map(([dx, dy]) => ({ p: [x + dx, y + dy] as Point, across: -1 }));
  for (let j = 0; j < sites.length; j++) {
    if (j === i) continue;
    const nx = sites[j][0] - x;
    const ny = sites[j][1] - y;
    const mx = x + nx / 2;
    const my = y + ny / 2;
    const side = (p: Point) => (p[0] - mx) * nx + (p[1] - my) * ny;
    const next: Corner[] = [];
    for (let k = 0; k < cell.length; k++) {
      const c = cell[k];
      const d = cell[(k + 1) % cell.length];
      const sc = side(c.p);
      const sd = side(d.p);
      const cut = (): Point => {
        const t = sc / (sc - sd);
        return [c.p[0] + (d.p[0] - c.p[0]) * t, c.p[1] + (d.p[1] - c.p[1]) * t];
      };
      if (sc <= 0) {
        next.push(c);
        if (sd > 0) next.push({ p: cut(), across: j });
      } else if (sd <= 0) next.push({ p: cut(), across: c.across });
    }
    cell = next;
  }
  return cell;
}

function areaOf(o: readonly Point[]): number {
  let a = 0;
  for (let i = 0; i < o.length; i++) {
    const p = o[i];
    const q = o[(i + 1) % o.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

function deepest(o: readonly Point[]): { center: Point; room: number } {
  const xs = o.map((p) => p[0]);
  const ys = o.map((p) => p[1]);
  const [l, r, t, b] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  let center: Point = [(l + r) / 2, (t + b) / 2];
  let room = -1;
  let step = Math.max(r - l, b - t) / 8;
  const probe = (p: Point) => {
    if (!inPolygon(o, p[0], p[1])) return;
    const d = distanceToPath(p, o);
    if (d > room) [center, room] = [p, d];
  };
  for (let x = l + step / 2; x < r; x += step)
    for (let y = t + step / 2; y < b; y += step) probe([x, y]);
  for (let pass = 0; pass < 3; pass++) {
    step /= 2;
    const [cx, cy] = center;
    for (let i = -2; i <= 2; i++)
      for (let j = -2; j <= 2; j++) probe([cx + i * step, cy + j * step]);
  }
  return { center, room };
}

/**
 * Rebuilds an island from one point per region. Borders too short to see
 * are closed up, so every pair of neighbors plainly shares a side.
 * `labels: false` skips finding centers.
 */
export function regionMap(points: readonly Point[], labels = true): RegionMap {
  const n = points.length;
  const gap = spacing(points);
  const sites = [...points, ...seaAround(points, gap)];

  const corners: Point[] = [];
  const weld = (p: Point) => {
    for (let k = 0; k < corners.length; k++) if (far(corners[k], p) < 0.05) return k;
    corners.push(p);
    return corners.length - 1;
  };
  const rings = points.map((_, i) =>
    cellOf(sites, i).map((c) => ({ at: weld(c.p), across: c.across < n ? c.across : -1 })),
  );

  // Close up short edges, shortest first.
  const root = corners.map((_, k) => k);
  const find = (k: number): number => {
    if (root[k] !== k) root[k] = find(root[k]);
    return root[k];
  };
  const edges: [number, number, number][] = [];
  for (const ring of rings)
    ring.forEach((c, k) => {
      const d = ring[(k + 1) % ring.length];
      const len = far(corners[c.at], corners[d.at]);
      if (len < gap * (c.across < 0 ? 0.25 : 0.42)) edges.push([len, c.at, d.at]);
    });
  edges.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  const sum = corners.map((p) => [p[0], p[1], 1]);
  for (const [, a, b] of edges) {
    const [ra, rb] = [find(a), find(b)];
    if (ra === rb) continue;
    const [sa, sb] = [sum[ra], sum[rb]];
    if (far([sa[0] / sa[2], sa[1] / sa[2]], [sb[0] / sb[2], sb[1] / sb[2]]) > gap * 0.5) continue;
    root[rb] = ra;
    for (let k = 0; k < 3; k++) sa[k] += sb[k];
  }
  const where = (k: number): Point => {
    const s = sum[find(k)];
    return [s[0] / s[2], s[1] / s[2]];
  };

  const borders: Border[] = [];
  const neighbors: number[][] = points.map(() => []);
  const regions = rings.map((ring, i) => {
    const kept = ring.filter((c, k) => find(c.at) !== find(ring[(k + 1) % ring.length].at));
    const outline = kept.map((c) => where(c.at));
    kept.forEach((c, k) => {
      if (c.across >= 0 && !neighbors[i].includes(c.across)) neighbors[i].push(c.across);
      if (c.across < 0 || c.across > i)
        borders.push({ a: i, b: c.across, from: outline[k], to: outline[(k + 1) % kept.length] });
    });
    const spot = labels ? deepest(outline) : { center: points[i], room: 0 };
    return { outline, area: areaOf(outline), ...spot };
  });
  return { regions, borders, neighbors };
}

/** The same map mirrored left to right (`way` 1), top to bottom (2), or both (3). */
export function mirrorMap(map: RegionMap, way: number): RegionMap {
  if (!way) return map;
  const flip = ([x, y]: Point): Point => [way & 1 ? SPAN - x : x, way & 2 ? SPAN - y : y];
  const turns = way !== 3;
  return {
    neighbors: map.neighbors,
    regions: map.regions.map((r) => {
      const outline = r.outline.map(flip);
      return { ...r, center: flip(r.center), outline: turns ? outline.reverse() : outline };
    }),
    borders: map.borders.map((b) => ({
      ...b,
      from: flip(turns ? b.to : b.from),
      to: flip(turns ? b.from : b.to),
    })),
  };
}

export interface RegionOptions {
  /** How many regions. */
  count: number;
  /** How deep the bays go, from 0 to 1. */
  bays?: number;
  /** Fewest neighbors any region may have. Defaults to 2. */
  fewest?: number;
  tries?: number;
}

/** Whether a map is one piece of land with even, roomy regions and no lakes. */
function sound(map: RegionMap, points: readonly Point[], fewest: number): boolean {
  const { regions, neighbors, borders } = map;
  const board = { size: regions.length, neighbors: (i: number) => neighbors[i] };
  if (flood(board, 0, () => true).length !== regions.length - 1) return false;
  if (neighbors.some((list) => list.length < fewest)) return false;
  for (let i = 0; i < neighbors.length; i++)
    for (const j of neighbors[i]) if (!neighbors[j].includes(i)) return false;
  // One coast with no pinch points.
  const coast = borders.filter((b) => b.b < 0);
  const key = (p: Point) => `${p[0]},${p[1]}`;
  const next = new Map(coast.map((b) => [key(b.from), key(b.to)]));
  if (next.size !== coast.length || !coast.length) return false;
  let at = key(coast[0].from);
  for (let k = 0; k < coast.length; k++) {
    at = next.get(at) ?? '';
    if (at === key(coast[0].from) && k < coast.length - 1) return false;
  }
  if (at !== key(coast[0].from)) return false;
  const gap = spacing(points);
  if (borders.some((b) => b.b >= 0 && far(b.from, b.to) < gap * 0.4)) return false;
  const mean = regions.reduce((s, r) => s + r.area, 0) / regions.length;
  const room = Math.min(...regions.map((r) => r.room));
  return (
    regions.every((r) => r.area > mean * 0.72 && r.area < mean * 1.35) && room * room > mean * 0.17
  );
}

/**
 * Points for an island of `count` even regions joined in one piece, or null
 * when none turned up. Pass them to `regionMap`.
 */
export function makeRegions(random: Random, o: RegionOptions): Point[] | null {
  const { count, bays = 0.5, fewest = 2, tries = 60 } = o;
  return generate<Point[] | null>(random, {
    tries,
    fallback: null,
    make(r) {
      const box = [4, 4, SPAN - 4, SPAN - 4] as const;
      const coast = roundCorners(randomLoop(r, box, 9, bays), 12);
      let area = areaOf(coast);
      if (area < 0) area = -area;
      const gap = Math.sqrt(area / count) * 0.8;
      let pts = scatter<Point>(r, count, {
        from: (q) => randomPoint(q, box),
        gap,
        fits: (p) => inPolygon(coast, p[0], p[1]),
        tries: count * 60,
      });
      if (pts.length < count) return null;
      // Even the regions out.
      for (let pass = 0; pass < 6; pass++) {
        const m = regionMap(pts, false);
        pts = m.regions.map(({ outline }, i) => {
          let [cx, cy, a] = [0, 0, 0];
          for (let k = 0; k < outline.length; k++) {
            const [p, q] = [outline[k], outline[(k + 1) % outline.length]];
            const w = p[0] * q[1] - q[0] * p[1];
            a += w;
            cx += (p[0] + q[0]) * w;
            cy += (p[1] + q[1]) * w;
          }
          if (!a) return pts[i];
          return [Math.round(cx / (3 * a)), Math.round(cy / (3 * a))] as Point;
        });
      }
      // Fill the span.
      const m = regionMap(pts, false);
      const all = m.regions.flatMap((g) => g.outline);
      const xs = all.map((p) => p[0]);
      const ys = all.map((p) => p[1]);
      const [l, t] = [Math.min(...xs), Math.min(...ys)];
      const size = Math.max(Math.max(...xs) - l, Math.max(...ys) - t);
      const k = SPAN / size;
      pts = pts.map(([x, y]) => [Math.round((x - l) * k), Math.round((y - t) * k)] as Point);
      if (pts.some(([x, y]) => x < 0 || y < 0 || x > SPAN || y > SPAN)) return null;
      pts.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
      return sound(regionMap(pts), pts, fewest) ? pts : null;
    },
  });
}

/**
 * A kind of terrain for each region. `counts[k]` regions get kind `k`, and
 * `clump` from 0 to 1 gathers each kind into patches.
 */
export function spreadTerrain(
  random: Random,
  neighbors: readonly number[][],
  counts: readonly number[],
  clump = 0.5,
): number[] {
  const kinds = random.shuffle(counts.flatMap((c, k) => Array<number>(c).fill(k)));
  const alike = (i: number, k: number) => neighbors[i].filter((j) => kinds[j] === k).length;
  for (let t = 0; t < kinds.length * 12; t++) {
    if (random.next() >= clump) continue;
    const a = random.int(0, kinds.length - 1);
    const b = random.int(0, kinds.length - 1);
    if (kinds[a] === kinds[b]) continue;
    const gain = alike(a, kinds[b]) + alike(b, kinds[a]) - alike(a, kinds[a]) - alike(b, kinds[b]);
    if (gain > 0) [kinds[a], kinds[b]] = [kinds[b], kinds[a]];
  }
  return kinds;
}
