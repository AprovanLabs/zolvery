// Builds the regional maps of Missing Countries from Natural Earth.
// `pnpm puzzles missing-countries` reports what it would write; `--yes` writes it.
import { type Chart, type Place, REGIONS, type Region } from '../../games/missing-countries/atlas';
import { countries, states } from './trivia/facts';
import { emit, type Ring, type Shape, stateShapes, worldShapes } from './trivia/source';

type P = [number, number];
const W = 600;
const H = 520;

interface Spec {
  /** Center longitude and latitude, and the width shown in degrees of latitude. */
  at: P;
  span: number;
  ids?: string;
  keep?: (id: string, at: P) => boolean;
  us?: boolean;
  /** Places drawn but never hidden. */
  stay?: string;
}

const SPECS: Record<string, Spec> = {
  'west-europe': {
    at: [5, 49.5],
    span: 33,
    ids: 'PRT ESP FRA GBR IRL BEL NLD LUX CHE ITA DEU AUT DNK NOR SWE CZE SVN',
    stay: 'NOR SWE',
  },
  'east-europe': {
    at: [23, 48.5],
    span: 31,
    ids: 'POL CZE SVK HUN AUT SVN HRV BIH SRB MNE ALB MKD GRC BGR ROU MDA UKR BLR LTU LVA EST ITA DEU',
  },
  'north-africa': {
    at: [9, 18],
    span: 58,
    ids: 'MAR DZA TUN LBY EGY MRT MLI NER TCD SDN SEN GMB GNB GIN SLE LBR CIV BFA GHA TGO BEN NGA CMR CAF',
  },
  'south-africa': {
    at: [28, -12],
    span: 54,
    ids: 'KEN UGA COD COG GAB RWA BDI TZA AGO ZMB MWI MOZ ZWE BWA NAM ZAF SWZ LSO MDG',
  },
  'middle-east': {
    at: [51, 30.5],
    span: 50,
    ids: 'TUR SYR LBN ISR JOR IRQ IRN SAU KWT QAT ARE OMN YEM EGY GEO ARM AZE TKM UZB KAZ AFG PAK TJK KGZ CYP',
    stay: 'ISR KAZ EGY',
  },
  'east-asia': {
    at: [106, 22],
    span: 84,
    ids: 'IND PAK NPL BTN BGD LKA CHN MNG PRK KOR JPN MMR THA LAO KHM VNM MYS IDN PHL BRN TLS',
  },
  'central-america': {
    at: [-81, 16],
    span: 29,
    ids: 'MEX GTM BLZ SLV HND NIC CRI PAN CUB JAM HTI DOM',
    stay: 'MEX',
  },
  'south-america': {
    at: [-60, -21],
    span: 84,
    ids: 'COL VEN GUY SUR ECU PER BOL BRA PRY CHL ARG URY',
  },
  'us-west': {
    at: [-110, 38],
    span: 34,
    us: true,
    keep: (id, [x]) => x < -94 && id !== 'AK' && id !== 'HI',
  },
  'us-east': { at: [-82.5, 36.5], span: 29, us: true, keep: (_, [x]) => x >= -96 },
};

const rad = Math.PI / 180;
/** Lambert azimuthal equal-area around a center, in degrees of arc. */
function project([lon0, lat0]: P) {
  const s0 = Math.sin(lat0 * rad);
  const c0 = Math.cos(lat0 * rad);
  return ([lon, lat]: P): P => {
    const l = (lon - lon0) * rad;
    const s = Math.sin(lat * rad);
    const c = Math.cos(lat * rad);
    const d = 1 + s0 * s + c0 * c * Math.cos(l);
    const k = Math.sqrt(2 / Math.max(d, 0.05)) / rad;
    return [k * c * Math.sin(l), k * (c0 * s - s0 * c * Math.cos(l))];
  };
}

const PAD = 20;
function clip(ring: P[]): P[] {
  let out = ring;
  const edges: [number, number, number][] = [
    [0, -PAD, 1],
    [0, W + PAD, -1],
    [1, -PAD, 1],
    [1, H + PAD, -1],
  ];
  for (const [ax, v, dir] of edges) {
    const src = out;
    out = [];
    for (let i = 0; i < src.length; i++) {
      const a = src[i];
      const b = src[(i + 1) % src.length];
      const ina = (a[ax] - v) * dir >= 0;
      const inb = (b[ax] - v) * dir >= 0;
      if (ina) out.push(a);
      if (ina !== inb) {
        const t = (v - a[ax]) / (b[ax] - a[ax]);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
    }
    if (!out.length) break;
  }
  return out;
}

function simplify(pts: P[], tol: number): P[] {
  if (pts.length < 4) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = pts[a];
    const dx = pts[b][0] - ax;
    const dy = pts[b][1] - ay;
    const len = Math.hypot(dx, dy) || 1;
    let far = 0;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const d =
        dx || dy
          ? Math.abs(dy * (pts[i][0] - ax) - dx * (pts[i][1] - ay)) / len
          : Math.hypot(pts[i][0] - ax, pts[i][1] - ay);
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

const areaOf = (r: P[]) =>
  Math.abs(
    r.reduce((s, p, i) => {
      const q = r[(i + 1) % r.length];
      return s + p[0] * q[1] - q[0] * p[1];
    }, 0) / 2,
  );

function path(r: P[]): string {
  const pts: P[] = [];
  for (const [x, y] of r) {
    const p: P = [Math.round(x), Math.round(y)];
    const l = pts[pts.length - 1];
    if (!l || l[0] !== p[0] || l[1] !== p[1]) pts.push(p);
  }
  if (pts.length < 3) return '';
  let d = `M${pts[0][0]} ${pts[0][1]}l`;
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i][0] - pts[i - 1][0];
    const dy = pts[i][1] - pts[i - 1][1];
    d += `${i > 1 && dx >= 0 ? ' ' : ''}${dx}${dy < 0 ? '' : ' '}${dy}`;
  }
  return `${d}z`;
}

const inside = ([x, y]: P, r: P[]) => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i];
    const [xj, yj] = r[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};

const world = await worldShapes();
const us = await stateShapes('USA');
const files: Record<string, unknown> = {};
files.names = [...countries.map((c) => c.entry), ...states.map((s) => s.entry)];

for (const [id, spec] of Object.entries(SPECS)) {
  const proj = project(spec.at);
  const k = W / spec.span;
  const to = (p: P): P => {
    const [x, y] = proj(p);
    return [W / 2 + x * k, H / 2 - y * k];
  };
  const far = (r: Ring) => {
    // Skip land on the far side of the globe.
    const [lon, lat] = r[0];
    const dl = Math.abs(((lon - spec.at[0] + 540) % 360) - 180);
    return dl > 100 || Math.abs(lat - spec.at[1]) > 80;
  };
  const rings = (s: Shape, min: number) =>
    s.polys
      .filter((p) => !far(p[0]))
      .map((p) => p.map((r) => clip(r.slice(0, -1).map(to))))
      .filter((p) => p[0].length > 2)
      .map((p) => ({ p, a: areaOf(p[0]) }))
      .sort((x, y) => y.a - x.a)
      .filter((x, i) => i === 0 || x.a >= min);
  const draw = (rs: { p: P[][] }[], tol: number) =>
    rs
      .flatMap(({ p }) =>
        p.filter((r) => r.length > 2).map((r) => path(simplify([...r, r[0]], tol).slice(0, -1))),
      )
      .join('');

  const source = spec.us ? us : world;
  const facts = spec.us ? states : countries;
  const chosen = spec.ids
    ? spec.ids.split(' ')
    : facts.filter((f) => spec.keep!(f.id, f.at)).map((f) => f.id);
  const stay = new Set((spec.stay ?? '').split(' '));
  const chart: Chart = { w: W, h: H, back: '', shapes: {} };
  const places: Place[] = [];
  const report: string[] = [];
  for (const f of facts) {
    if (!chosen.includes(f.id)) continue;
    const shape = source.find((s) => s.id === f.id)!;
    const rs = rings(shape, 6);
    if (!rs.length) throw new Error(`${f.id} is off the ${id} map`);
    let at = to(f.at);
    const main = rs[0].p[0];
    if (!inside(at, main) || at[0] < 10 || at[0] > W - 10 || at[1] < 10 || at[1] > H - 10) {
      const c = main.reduce(
        (s, p) => [s[0] + p[0] / main.length, s[1] + p[1] / main.length],
        [0, 0],
      );
      at = [c[0], c[1]];
    }
    const size = rs.reduce((s, r) => s + r.a, 0);
    const d = draw(rs, 0.5);
    if (!d) continue;
    chart.shapes[f.id] = [d, Math.round(at[0]), Math.round(at[1])];
    const seen = at[0] > 15 && at[0] < W - 15 && at[1] > 15 && at[1] < H - 15;
    const level = stay.has(f.id) || !seen || rs[0].a < 180 ? 0 : f.fame;
    places.push({ id: f.id, name: f.entry, level, near: f.near.filter((n) => chosen.includes(n)) });
    report.push(`${f.id}:${Math.round(size)}${level ? '' : 'x'}`);
  }
  const others = [
    ...source.filter((s) => !chart.shapes[s.id]),
    ...(spec.us ? world.filter((s) => s.id !== 'USA') : []),
  ];
  chart.back = others.map((s) => draw(rings(s, 12), 1)).join('');
  const region: Region = {
    id,
    title: REGIONS[id],
    kind: spec.us ? 'state' : 'country',
    places,
  };
  files[`regions/${id}`] = region;
  files[`maps/${id}`] = chart;
  console.log(`${id} (${places.filter((p) => p.level).length}): ${report.join(' ')}`);
}
emit('missing-countries', files);
