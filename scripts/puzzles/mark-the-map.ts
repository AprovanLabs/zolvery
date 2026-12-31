// Builds Mark the Map's maps and places. Outlines come from Natural Earth,
// cities from Crowflight's list, and the coordinates of the landmarks and
// events in mark-the-map.txt from Wikidata (CC0).
import { readFileSync } from 'node:fs';
import { chance, deriveSeed } from 'zolvery/runtime';
import { atlas } from '../../games/crowflight/trip';
import { DAYS, PER_FILE, type Place, REGIONS, ROUNDS } from '../../games/mark-the-map/places';
import { distanceKm, type MapChart, onChart } from '../../packages/kit/src/play/geo';
import { api, emit, naturalEarth, sourceLines } from './sources';

const W = 600;
const H = 500;

/** West, south, east, north of what each map must show. */
const BOUNDS: Record<string, [number, number, number, number]> = {
  usa: [-125, 24.5, -66.5, 49.5],
  latin: [-117.5, 7.5, -59.3, 32.7],
  south: [-81.5, -56, -34.5, 12.5],
  europe: [-10.5, 35.2, 31, 61.6],
  africa: [-18, -35, 51.5, 37.5],
  mideast: [26, 12.3, 63, 43.8],
  india: [60.5, 5.8, 92.8, 46.5],
  eastasia: [97.5, 19.5, 145.5, 49],
  seasia: [93, -10.5, 127, 23],
  oceania: [113, -47.3, 179, -3.5],
};

const EASY = new Set(
  (
    'Seattle|Los Angeles|San Francisco|Las Vegas|Denver|Chicago|Houston|Dallas|Miami|Atlanta|' +
    'New Orleans|Washington, D.C.|New York|Boston|Lisbon|Madrid|Barcelona|Paris|London|Dublin|' +
    'Edinburgh|Amsterdam|Brussels|Venice|Rome|Milan|Berlin|Munich|Vienna|Prague|Athens|' +
    'Istanbul|Stockholm|Oslo|Copenhagen|Warsaw|Kyiv|Budapest|Tokyo|Seoul|Beijing|Shanghai|' +
    'Hong Kong|Manila|Hanoi|Bangkok|Singapore|Jakarta|Delhi|Mumbai|Kathmandu|Kabul|Tehran|' +
    'Dubai|Riyadh|Cairo|Casablanca|Lagos|Nairobi|Johannesburg|Cape Town|Addis Ababa|Bogotá|' +
    'Lima|Santiago|Buenos Aires|São Paulo|Rio de Janeiro|Caracas'
  ).split('|'),
);
/** Left out. */
const SKIP = new Set(['Lhasa', 'Urumqi']);

const NAMES: Record<string, string> = {
  'United States of America': 'United States',
  "People's Republic of China": 'China',
  'East Timor': 'Timor-Leste',
  'Turkish Republic of Northern Cyprus': 'Cyprus',
  'Czech Republic': 'Czechia',
  'Democratic Republic of the Congo': 'DR Congo',
  'Federated States of Micronesia': 'Micronesia',
  'District of Columbia': '',
};
/** Places on a border, or whose country is better left unsaid. */
const WHERE: Record<string, string> = {
  'Niagara Falls': 'United States and Canada',
  'Iguazu Falls': 'Argentina and Brazil',
  'Lake Titicaca': 'Peru and Bolivia',
  'Itaipu Dam': 'Brazil and Paraguay',
  'Mount Fitz Roy': 'Argentina and Chile',
  'Mount Roraima': 'Venezuela, Brazil, and Guyana',
  'Ojos del Salado': 'Chile and Argentina',
  'Mont Blanc': 'France and Italy',
  Matterhorn: 'Switzerland and Italy',
  'Strait of Dover': 'England and France',
  'Białowieża Forest': 'Poland and Belarus',
  'Dead Sea': '',
  'Strait of Hormuz': 'Iran and Oman',
  'Bab-el-Mandeb': 'Yemen and Djibouti',
  'Mount Everest': 'Nepal and China',
  K2: '',
  'Khyber Pass': 'Afghanistan and Pakistan',
  Panmunjom: 'North and South Korea',
  'Mount Paektu': 'China and North Korea',
  'Victoria Falls': 'Zambia and Zimbabwe',
  'Lake Victoria': 'Tanzania, Uganda, and Kenya',
  'Lake Chad': '',
  'Lake Kariba': 'Zambia and Zimbabwe',
  'Lake Malawi': '',
  'Mount Stanley': 'Uganda and DR Congo',
  'Mount Pelée': 'Martinique',
  Cayenne: 'French Guiana',
  Kourou: 'French Guiana',
  Gibraltar: '',
  'Vatican City': '',
  Monaco: '',
  'San Marino': '',
  Singapore: '',
  'Hong Kong': '',
  Macau: '',
  Luxembourg: '',
  Djibouti: '',
  'Four Corners': 'Arizona, Utah, Colorado, New Mexico',
  'Lake Tahoe': 'California and Nevada',
  'Hoover Dam': 'Nevada and Arizona',
  'Norfolk Island': 'Australia',
  'Washington, D.C.': '',
  'Kansas City': 'Missouri',
  'Gateway Arch': 'Missouri',
  'El Paso': 'Texas',
  'Portland, OR': '',
  Tijuana: 'Mexico',
  Leticia: 'Colombia',
  'Saint-Louis': 'Senegal',
  'Lord Howe Island': 'Australia',
};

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

function inRing([x, y]: XY, ring: XY[]) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** The area holding a point, or the nearest one for points just off a coast. */
function locate(features: any[], p: XY, name: (f: any) => string): string {
  let best = '';
  let least = 1.5;
  for (const f of features)
    for (const poly of polys(f.geometry)) {
      if (inRing(p, poly[0]) && !poly.slice(1).some((h) => inRing(p, h))) return name(f);
      for (const [x, y] of poly[0]) {
        const d = Math.hypot(x - p[0], y - p[1]);
        if (d < least) {
          least = d;
          best = name(f);
        }
      }
    }
  return best;
}

interface Entry {
  region: string;
  level: number;
  text?: string;
  name: string;
  title: string;
  q?: string;
  lat?: number;
  lon?: number;
}

async function resolveAll(entries: Entry[]) {
  for (let i = 0; i < entries.length; i += 50) {
    const batch = entries.slice(i, i + 50);
    const titles = encodeURIComponent(batch.map((e) => e.title).join('|'));
    const { query } = await api(
      `https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1&prop=pageprops&ppprop=wikibase_item|disambiguation&titles=${titles}`,
    );
    const moved = new Map<string, string>();
    for (const m of [...(query.normalized ?? []), ...(query.redirects ?? [])])
      moved.set(m.from, m.to);
    for (const e of batch) {
      let t = e.title;
      for (let k = 0; k < 3 && moved.has(t); k++) t = moved.get(t)!;
      const page = query.pages.find((p: any) => p.title === t);
      const props = page?.pageprops ?? {};
      if (!props.wikibase_item || 'disambiguation' in props)
        throw new Error(`No single article for ${e.title}`);
      e.q = props.wikibase_item;
    }
    const sparql = `SELECT ?i ?c WHERE { VALUES ?i { ${batch.map((e) => `wd:${e.q}`).join(' ')} } ?i wdt:P625 ?c }`;
    const res = await api(
      `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`,
    );
    const found = new Map<string, XY>();
    for (const b of res.results.bindings) {
      const m = /^Point\(([-\d.eE]+) ([-\d.eE]+)\)$/.exec(b.c.value);
      const id = b.i.value.split('/').pop();
      if (m && !found.has(id)) found.set(id, [Number(m[1]), Number(m[2])]);
    }
    for (const e of batch) {
      const at = found.get(e.q!);
      if (!at) throw new Error(`Wikidata ${e.q} has no coordinates for ${e.title}`);
      [e.lon, e.lat] = at;
    }
  }
}

const [land, lakes, borders, states, rivers, countries, provinces, towns] = await Promise.all(
  [
    'land',
    'lakes',
    'admin_0_boundary_lines_land',
    'admin_1_states_provinces_lines',
    'rivers_lake_centerlines',
    'admin_0_countries',
    'admin_1_states_provinces',
    'populated_places_simple',
  ].map(naturalEarth),
);
const usStates = provinces.filter((f) => f.properties.adm0_a3 === 'USA');
const named = (n: string) => NAMES[n] ?? n;

const files: Record<string, unknown> = {};
const charts: Record<string, MapChart> = {};
for (const r of Object.keys(REGIONS)) {
  charts[r] = draw(chartFor(BOUNDS[r]), { land, lakes, borders, states, rivers }, r);
  files[`maps/${r}`] = charts[r];
  console.log(r, Math.round(JSON.stringify(charts[r]).length / 1024), 'KB');
}

const entries: Entry[] = [];
let region = '';
for (const line of sourceLines('mark-the-map')) {
  if (line.startsWith('[')) {
    region = line.slice(1, -1);
    if (!REGIONS[region]) throw new Error(`Unknown region ${region}`);
    continue;
  }
  const [level, name, text, title] = line.split('|');
  entries.push({ region, level: Number(level), name, text, title: title || name });
}
await resolveAll(entries);

const round = (v: number) => Math.round(v * 100) / 100;
const places: Place[] = [];
function add(e: Entry) {
  const [w, s, east, n] = BOUNDS[e.region];
  const lat = round(e.lat!);
  const lon = round(e.lon!);
  if (lon < w - 0.5 || lon > east + 0.5 || lat < s - 0.5 || lat > n + 0.5)
    throw new Error(`${e.name} at ${lat}, ${lon} is outside ${e.region}`);
  if (places.some((p) => p.name === e.name)) throw new Error(`${e.name} appears twice`);
  const where =
    WHERE[e.name] ??
    (e.region === 'usa'
      ? locate(usStates, [lon, lat], (f) => named(f.properties.name))
      : locate(countries, [lon, lat], (f) => named(f.properties.NAME_EN)));
  const p: Place = { region: e.region, name: e.name, lat, lon, level: e.level };
  if (where && ![where, `${where} City`, `${where} la Vella`].includes(e.name)) p.where = where;
  if (e.text?.startsWith('?')) p.clue = e.text.slice(1);
  else if (e.text) p.fact = e.text;
  places.push(p);
}
entries.forEach(add);

const cities = atlas(readFileSync('games/crowflight/cities.txt', 'utf8'));
const within = (r: string, c: { lat: number; lon: number }) => {
  const [w, s, e, n] = BOUNDS[r];
  return c.lon >= w && c.lon <= e && c.lat >= s && c.lat <= n;
};
for (const [home, list] of Object.entries(cities))
  for (const c of list) {
    if (SKIP.has(c.name) || places.some((p) => p.name === c.name)) continue;
    const r =
      home === 'asia'
        ? ['mideast', 'india', 'seasia', 'eastasia'].find((k) => within(k, c))!
        : home;
    const town = towns
      .map((t) => t.properties)
      .filter((t) => Math.hypot(t.latitude - c.lat, t.longitude - c.lon) < 0.25)
      .sort((a, b) => b.pop_max - a.pop_max)[0];
    const known = town && (town.adm0cap || town.pop_max > (r === 'usa' ? 1_500_000 : 2_000_000));
    add({
      region: r,
      name: c.name,
      title: c.name,
      lat: c.lat,
      lon: c.lon,
      level: EASY.has(c.name) ? 1 : known ? 2 : 3,
    });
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
