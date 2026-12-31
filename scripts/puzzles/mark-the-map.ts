// Builds Mark the Map's maps and places. Outlines come from Natural Earth and
// places from the `places-builtin` collection of the fact bank.
import { chance, deriveSeed } from 'zolvery/runtime';
import { DAYS, PER_FILE, type Place, REGIONS, ROUNDS } from '../../games/mark-the-map/places';
import { distanceKm, type MapChart, onChart } from '../../packages/kit/src/play/geo';
import { readCollection } from './facts/bank';
import { BOUNDS, placeOf, within } from './facts/places';
import { emit, naturalEarth } from './sources';

const W = 600;
const H = 500;

type XY = [number, number];

function chartFor([w, s, e, n]: [number, number, number, number]) {
  const squeeze = Math.cos((((s + n) / 2) * Math.PI) / 180);
  const pad = 0.9;
  const ky = Math.min((W * pad) / ((e - w) * squeeze), (H * pad) / (n - s));
  const kx = ky * squeeze;
  const r = (v: number) => Math.round(v * 10000) / 10000;
  return {
    west: r((w + e) / 2 - W / 2 / kx),
    north: r((s + n) / 2 + H / 2 / ky),
    kx: r(kx),
    ky: r(ky),
    width: W,
    height: H,
    land: '',
  } as MapChart;
}

const M = 12;
/** Sutherland–Hodgman against the chart with a margin. */
function clip(ring: XY[]): XY[] {
  const edges: [0 | 1, number, number][] = [
    [0, -M, 1],
    [0, W + M, -1],
    [1, -M, 1],
    [1, H + M, -1],
  ];
  let out = ring;
  for (const [k, at, sign] of edges) {
    const next: XY[] = [];
    for (let i = 0; i < out.length; i++) {
      const a = out[i];
      const b = out[(i + 1) % out.length];
      const ina = (a[k] - at) * sign >= 0;
      const inb = (b[k] - at) * sign >= 0;
      if (ina) next.push(a);
      if (ina !== inb) {
        const t = (at - a[k]) / (b[k] - a[k]);
        next.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
    }
    out = next;
    if (!out.length) break;
  }
  return out;
}

function simplify(pts: XY[], tol: number): XY[] {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = pts[a];
    const dx = pts[b][0] - ax;
    const dy = pts[b][1] - ay;
    const len = Math.hypot(dx, dy);
    let far = 0;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i][0] - ax;
      const py = pts[i][1] - ay;
      const d = len ? Math.abs(px * dy - py * dx) / len : Math.hypot(px, py);
      if (d > far) {
        far = d;
        at = i;
      }
    }
    if (far > tol) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

const area = (r: XY[]) =>
  Math.abs(
    r.reduce((s, p, i) => {
      const q = r[(i + 1) % r.length];
      return s + p[0] * q[1] - q[0] * p[1];
    }, 0) / 2,
  );

/** Half-unit steps, written as short relative moves. */
function path(pts: XY[], close: boolean): string {
  const q = pts.map(([x, y]) => [Math.round(x * 2), Math.round(y * 2)]);
  const f = (v: number) => String(v / 2).replace(/^(-?)0\./, '$1.');
  const list = (vs: number[]) =>
    vs
      .map(f)
      .reduce(
        (out, v, i, all) =>
          !i || v[0] === '-' || (v[0] === '.' && all[i - 1].includes('.'))
            ? out + v
            : `${out} ${v}`,
        '',
      );
  const moves: number[] = [];
  let [x, y] = q[0];
  for (const [nx, ny] of q.slice(1)) {
    if (nx === x && ny === y) continue;
    moves.push(nx - x, ny - y);
    [x, y] = [nx, ny];
  }
  if (moves.length < (close ? 4 : 2)) return '';
  return `M${list(q[0])}l${list(moves)}${close ? 'z' : ''}`;
}

const polys = (g: any): XY[][][] => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);
const strands = (g: any): XY[][] => (g.type === 'LineString' ? [g.coordinates] : g.coordinates);

function draw(c: MapChart, layers: Record<string, any[]>, region: string): MapChart {
  const proj = ([lon, lat]: XY): XY => {
    const p = onChart(c, { lat, lon });
    return [p.x, p.y];
  };
  const tol = 0.45;
  const shapes = (features: any[], least: number) => {
    let out = '';
    for (const f of features)
      for (const poly of polys(f.geometry))
        poly.forEach((ring, i) => {
          const r = clip(ring.slice(0, -1).map(proj));
          if (r.length < 3 || area(r) < (i ? least * 3 : least)) return;
          const s = simplify([...r, r[0]], tol).slice(0, -1);
          if (s.length >= 3) out += path(s, true);
        });
    return out;
  };
  const lines = (features: any[]) => {
    let out = '';
    const inside = ([x, y]: XY) => x > -M && x < W + M && y > -M && y < H + M;
    for (const f of features)
      for (const line of strands(f.geometry)) {
        const pts = line.map(proj);
        let run: XY[] = [];
        const flush = () => {
          if (run.length > 1) out += path(simplify(run, tol * 1.3), false);
          run = [];
        };
        pts.forEach((p, i) => {
          if (
            inside(p) ||
            (i > 0 && inside(pts[i - 1])) ||
            (i + 1 < pts.length && inside(pts[i + 1]))
          )
            run.push(p);
          else flush();
        });
        flush();
      }
    return out;
  };
  const borders =
    region === 'usa'
      ? [...layers.borders, ...layers.states.filter((f) => f.properties.ADM0_A3 === 'USA')]
      : layers.borders;
  return {
    ...c,
    land: shapes(layers.land, 1.2),
    lakes: shapes(layers.lakes, 6),
    lines: lines(borders),
    rivers: lines(
      layers.rivers.filter(
        (f) => f.properties.scalerank <= (region === 'africa' || region === 'south' ? 3 : 4),
      ),
    ),
  };
}

const [land, lakes, borders, states, rivers] = await Promise.all(
  [
    'land',
    'lakes',
    'admin_0_boundary_lines_land',
    'admin_1_states_provinces_lines',
    'rivers_lake_centerlines',
  ].map(naturalEarth),
);

const files: Record<string, unknown> = {};
const charts: Record<string, MapChart> = {};
for (const r of Object.keys(REGIONS)) {
  charts[r] = draw(chartFor(BOUNDS[r]), { land, lakes, borders, states, rivers }, r);
  files[`maps/${r}`] = charts[r];
  console.log(r, Math.round(JSON.stringify(charts[r]).length / 1024), 'KB');
}

const places = readCollection('places-builtin').map(placeOf);
const names = new Set<string>();
for (const p of places) {
  if (!REGIONS[p.region]) throw new Error(`Unknown region ${p.region}`);
  if (!within(p.region, p, 0.5))
    throw new Error(`${p.name} at ${p.lat}, ${p.lon} is outside ${p.region}`);
  if (names.has(p.name)) throw new Error(`${p.name} appears twice`);
  names.add(p.name);
}

for (const r of Object.keys(REGIONS)) {
  const mine = places.filter((p) => p.region === r);
  files[`regions/${r}`] = mine;
  console.log(
    r,
    mine.length,
    [1, 2, 3].map((l) => mine.filter((p) => p.level === l).length).join('/'),
  );
}

// Deal every place into days, each with five regions and a spread of levels.
const random = chance(await deriveSeed('zolvery-puzzles', 'mark-the-map'));
if (places.length < DAYS * ROUNDS) throw new Error(`Only ${places.length} places for ${DAYS} days`);
// Spare hard places stay in practice only.
const pool = random
  .shuffle(places)
  .sort((a, b) => a.level - b.level)
  .slice(0, DAYS * ROUNDS);
// Spread each level evenly over the days.
const days: Place[][] = Array.from({ length: DAYS }, () => []);
for (let k = 0; k < ROUNDS; k++) {
  const band = random.shuffle(pool.slice(k * DAYS, (k + 1) * DAYS));
  const order = random.shuffle(days);
  for (const d of order) {
    let i = band.findIndex((p) => d.every((o) => o.region !== p.region));
    if (i < 0) i = band.findIndex((p) => d.every((o) => distanceKm(o, p) > 300));
    d.push(band.splice(Math.max(0, i), 1)[0]);
  }
}
// Mend days that repeat a region by trading with another day.
const clash = (d: Place[]) => d.length - new Set(d.map((p) => p.region)).size;
for (const d of days)
  for (let k = 0; k < ROUNDS && clash(d); k++)
    for (const o of days) {
      if (o === d) continue;
      [d[k], o[k]] = [o[k], d[k]];
      if (!clash(o) && clash(d) === 0) break;
      [d[k], o[k]] = [o[k], d[k]];
    }
console.log('Days repeating a region:', days.filter(clash).length);
for (let i = 0; i < DAYS; i += PER_FILE)
  files[`days/${i / PER_FILE}`] = days.slice(i, i + PER_FILE);

if (process.argv.includes('--list'))
  for (const p of places) console.log(`${p.region}\t${p.level}\t${p.name}\t${p.where ?? ''}`);
emit('mark-the-map', files);
