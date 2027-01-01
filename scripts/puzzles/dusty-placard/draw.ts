// Turns the compact drawings of Dusty Placard's objects into scenes.
//
// Each line of a drawing is a style and one or more shapes split by `;`.
// Paints: a accent, d deep, t tint, w paper, s soft, f faint, m muted, k ink.
//   a      filled with an ink outline        .a     filled, no outline
//   -      ink line, `-d` a line in a paint  ~      thin ink line, `~d` thin in a paint
//   =a12   an outlined tube 12 wide          _d8    a plain stroke 8 wide
// Shapes: `r x y w h [round]`, `c x y r`, `o x y rx ry`, or an SVG path.
// Blocks end with `]`:
//   [turn deg cx cy]  [move dx dy]  [flip cx]  [both cx]  [scale k cx cy]
//   [rep n dx dy]     [spin n cx cy deg]

import type { Scene, ScenePaint, SceneShape } from '../../../packages/kit/src/api';

const PAINT: Record<string, ScenePaint> = {
  a: 'accent',
  d: 'deep',
  t: 'tint',
  w: 'paper',
  s: 'soft',
  f: 'faint',
  m: 'muted',
  k: 'ink',
};

export const W = 360;
export const H = 270;
const LINE = 4.5;
const THIN = 3;
/** Where objects rest. */
const FLOOR = 226;

type M = [number, number, number, number, number, number];
const ID: M = [1, 0, 0, 1, 0, 0];
const mul = (p: M, q: M): M => [
  p[0] * q[0] + p[2] * q[1],
  p[1] * q[0] + p[3] * q[1],
  p[0] * q[2] + p[2] * q[3],
  p[1] * q[2] + p[3] * q[3],
  p[0] * q[4] + p[2] * q[5] + p[4],
  p[1] * q[4] + p[3] * q[5] + p[5],
];
const move = (x: number, y: number): M => [1, 0, 0, 1, x, y];
const about = (m: M, x: number, y: number) => mul(move(x, y), mul(m, move(-x, -y)));
const turn = (deg: number, x: number, y: number) => {
  const r = (deg * Math.PI) / 180;
  return about([Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0], x, y);
};
const ap = (m: M, x: number, y: number) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

type Geo =
  | { k: 'c'; x: number; y: number; r: number }
  | { k: 'o'; x: number; y: number; rx: number; ry: number }
  | { k: 'r'; x: number; y: number; w: number; h: number; q: number }
  | { k: 'p'; pts: number[]; closed: boolean };

interface Item {
  g: Geo;
  fill?: ScenePaint;
  line?: ScenePaint;
  width?: number;
  thick?: boolean;
  tube?: boolean;
}

function arc(
  x0: number,
  y0: number,
  rx: number,
  ry: number,
  rot: number,
  big: number,
  sw: number,
  x1: number,
  y1: number,
  out: number[],
) {
  const ph = (rot * Math.PI) / 180;
  const c = Math.cos(ph);
  const s = Math.sin(ph);
  const dx = (x0 - x1) / 2;
  const dy = (y0 - y1) / 2;
  const px = c * dx + s * dy;
  const py = -s * dx + c * dy;
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  const l = (px * px) / (rx * rx) + (py * py) / (ry * ry);
  if (l > 1) {
    rx *= Math.sqrt(l);
    ry *= Math.sqrt(l);
  }
  const num = rx * rx * ry * ry - rx * rx * py * py - ry * ry * px * px;
  const den = rx * rx * py * py + ry * ry * px * px;
  const k = (big === sw ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cxp = (k * rx * py) / ry;
  const cyp = (-k * ry * px) / rx;
  const cx = c * cxp - s * cyp + (x0 + x1) / 2;
  const cy = s * cxp + c * cyp + (y0 + y1) / 2;
  const a0 = Math.atan2((py - cyp) / ry, (px - cxp) / rx);
  let da = Math.atan2((-py - cyp) / ry, (-px - cxp) / rx) - a0;
  if (sw && da < 0) da += 2 * Math.PI;
  if (!sw && da > 0) da -= 2 * Math.PI;
  const n = Math.max(6, Math.ceil((Math.abs(da) * Math.max(rx, ry)) / 3));
  for (let i = 1; i <= n; i++) {
    const a = a0 + (da * i) / n;
    const ex = rx * Math.cos(a);
    const ey = ry * Math.sin(a);
    out.push(cx + c * ex - s * ey, cy + s * ex + c * ey);
  }
}

function path(src: string): Geo[] {
  const tok = src.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)/g) ?? [];
  const out: Geo[] = [];
  let pts: number[] = [];
  let i = 0;
  let cmd = '';
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  let qx = 0;
  let qy = 0;
  let prev = '';
  const n = () => {
    const v = Number(tok[i++]);
    if (Number.isNaN(v)) throw new Error(`Bad path: ${src}`);
    return v;
  };
  const end = (closed: boolean) => {
    if (pts.length >= 4) out.push({ k: 'p', pts, closed });
    pts = [];
  };
  const bez = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number) => {
    const len =
      Math.hypot(x1 - x, y1 - y) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(x3 - x2, y3 - y2);
    const steps = Math.max(6, Math.ceil(len / 3));
    for (let j = 1; j <= steps; j++) {
      const t = j / steps;
      const u = 1 - t;
      pts.push(
        u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
        u * u * u * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3,
      );
    }
    qx = x2;
    qy = y2;
    x = x3;
    y = y3;
  };
  while (i < tok.length) {
    if (/[a-zA-Z]/.test(tok[i])) cmd = tok[i++];
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    const ox = rel ? x : 0;
    const oy = rel ? y : 0;
    if (C !== 'M' && C !== 'Z' && !pts.length) pts.push(x, y);
    switch (C) {
      case 'M':
        end(false);
        x = sx = ox + n();
        y = sy = oy + n();
        pts.push(x, y);
        cmd = rel ? 'l' : 'L';
        break;
      case 'L':
        x = ox + n();
        y = oy + n();
        pts.push(x, y);
        break;
      case 'H':
        x = ox + n();
        pts.push(x, y);
        break;
      case 'V':
        y = oy + n();
        pts.push(x, y);
        break;
      case 'C': {
        const a = [ox + n(), oy + n(), ox + n(), oy + n(), ox + n(), oy + n()];
        bez(a[0], a[1], a[2], a[3], a[4], a[5]);
        break;
      }
      case 'S': {
        const rx = 'CS'.includes(prev) ? 2 * x - qx : x;
        const ry = 'CS'.includes(prev) ? 2 * y - qy : y;
        const a = [ox + n(), oy + n(), ox + n(), oy + n()];
        bez(rx, ry, a[0], a[1], a[2], a[3]);
        break;
      }
      case 'Q':
      case 'T': {
        const cx = C === 'Q' ? ox + n() : 'QT'.includes(prev) ? 2 * x - qx : x;
        const cy = C === 'Q' ? oy + n() : 'QT'.includes(prev) ? 2 * y - qy : y;
        const ex = ox + n();
        const ey = oy + n();
        bez(
          x + ((cx - x) * 2) / 3,
          y + ((cy - y) * 2) / 3,
          ex + ((cx - ex) * 2) / 3,
          ey + ((cy - ey) * 2) / 3,
          ex,
          ey,
        );
        qx = cx;
        qy = cy;
        break;
      }
      case 'A': {
        const a = [n(), n(), n(), n(), n(), ox + n(), oy + n()];
        arc(x, y, a[0], a[1], a[2], a[3], a[4], a[5], a[6], pts);
        x = a[5];
        y = a[6];
        break;
      }
      case 'Z':
        end(true);
        x = sx;
        y = sy;
        break;
      default:
        throw new Error(`Unknown command ${cmd} in ${src}`);
    }
    prev = C;
  }
  end(false);
  return out;
}

function geo(src: string): Geo[] {
  const t = src.trim();
  const m = /^([rco])\s+(.*)$/.exec(t);
  if (!m) return path(t);
  const v = m[2].split(/[\s,]+/).map(Number);
  if (v.some(Number.isNaN)) throw new Error(`Bad shape: ${t}`);
  if (m[1] === 'c' && v.length === 3) return [{ k: 'c', x: v[0], y: v[1], r: v[2] }];
  if (m[1] === 'o' && v.length === 4) return [{ k: 'o', x: v[0], y: v[1], rx: v[2], ry: v[3] }];
  if (m[1] === 'r' && (v.length === 4 || v.length === 5))
    return [{ k: 'r', x: v[0], y: v[1], w: v[2], h: v[3], q: v[4] ?? 0 }];
  throw new Error(`Bad shape: ${t}`);
}

function outline(g: Geo): Geo {
  if (g.k === 'p') return g;
  if (g.k === 'c' || g.k === 'o') {
    const rx = g.k === 'c' ? g.r : g.rx;
    const ry = g.k === 'c' ? g.r : g.ry;
    return path(
      `M${g.x + rx} ${g.y}A${rx} ${ry} 0 1 1 ${g.x - rx} ${g.y}A${rx} ${ry} 0 1 1 ${g.x + rx} ${g.y}Z`,
    )[0];
  }
  const { x, y, w, h } = g;
  const q = Math.min(g.q, w / 2, h / 2);
  if (!q) return path(`M${x} ${y}h${w}v${h}h${-w}Z`)[0];
  const A = `A${q} ${q} 0 0 1`;
  return path(
    `M${x + q} ${y}H${x + w - q}${A} ${x + w} ${y + q}V${y + h - q}${A} ${x + w - q} ${y + h}H${x + q}${A} ${x} ${y + h - q}V${y + q}${A} ${x + q} ${y}Z`,
  )[0];
}

function place(g: Geo, m: M): Geo {
  const straight = Math.abs(m[1]) < 1e-9 && Math.abs(m[2]) < 1e-9;
  const k = Math.abs(m[0]);
  if (g.k !== 'p' && (straight || g.k === 'c')) {
    const [x, y] = ap(m, g.x, g.y);
    if (g.k === 'c') return { k: 'c', x, y, r: g.r * Math.hypot(m[0], m[1]) };
    if (g.k === 'o') return { k: 'o', x, y, rx: g.rx * k, ry: g.ry * k };
    const [x2, y2] = ap(m, g.x + g.w, g.y + g.h);
    return { k: 'r', x: Math.min(x, x2), y: Math.min(y, y2), w: g.w * k, h: g.h * k, q: g.q * k };
  }
  const o = outline(g) as Extract<Geo, { k: 'p' }>;
  const pts: number[] = [];
  for (let i = 0; i < o.pts.length; i += 2) pts.push(...ap(m, o.pts[i], o.pts[i + 1]));
  return { k: 'p', pts, closed: o.closed };
}

function parse(src: string): Item[] {
  const lines = src
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('//'));
  let i = 0;
  const paint = (c: string) => {
    if (!PAINT[c]) throw new Error(`Unknown paint ${c}`);
    return PAINT[c];
  };
  const block = (m: M): Item[] => {
    const out: Item[] = [];
    while (i < lines.length) {
      const l = lines[i++];
      if (l === ']') return out;
      if (l.startsWith('[')) {
        const [op, ...rest] = l.slice(1, -1).trim().split(/\s+/);
        const v = rest.map(Number);
        const start = i;
        const run = (t: M) => {
          i = start;
          out.push(...block(mul(m, t)));
        };
        const flip = (cx: number) => about([-1, 0, 0, 1, 0, 0], cx, 0);
        if (op === 'turn') run(turn(v[0], v[1], v[2]));
        else if (op === 'move') run(move(v[0], v[1]));
        else if (op === 'flip') run(flip(v[0]));
        else if (op === 'scale') run(about([v[0], 0, 0, v[0], 0, 0], v[1], v[2]));
        else if (op === 'both') {
          run(ID);
          run(flip(v[0]));
        } else if (op === 'rep') for (let j = 0; j < v[0]; j++) run(move(j * v[1], j * v[2]));
        else if (op === 'spin')
          for (let j = 0; j < v[0]; j++) run(turn(j * (v[3] ?? 360 / v[0]), v[1], v[2]));
        else throw new Error(`Unknown block ${l}`);
        continue;
      }
      const sp = l.indexOf(' ');
      const style = l.slice(0, sp);
      const st = /^([.\-~=_]?)([a-z]?)([\d.]*)$/.exec(style);
      if (!st) throw new Error(`Bad style in ${l}`);
      const [, kind, c, num] = st;
      const wd = num ? Number(num) : 0;
      const all = l
        .slice(sp + 1)
        .split(';')
        .flatMap(geo)
        .map((raw) => place(raw, m));
      const open = kind === '-' || kind === '~' || kind === '=' || kind === '_';
      const scale = Math.hypot(m[0], m[1]);
      if (kind === '=') {
        for (const g of all) out.push({ g, line: 'ink', width: wd * scale, tube: true });
        for (const g of all) out.push({ g, line: paint(c), width: wd * scale, thick: true });
        continue;
      }
      for (const g of all) {
        if (g.k === 'p' && !open) g.closed = true;
        if (kind === '') out.push({ g, fill: paint(c), line: 'ink', width: wd || LINE });
        else if (kind === '.') out.push({ g, fill: paint(c) });
        else if (kind === '-') out.push({ g, line: c ? paint(c) : 'ink', width: wd || LINE });
        else if (kind === '~') out.push({ g, line: c ? paint(c) : 'ink', width: wd || THIN });
        else out.push({ g, line: paint(c), width: wd * scale, thick: true });
      }
    }
    return out;
  };
  return block(ID);
}

function bounds(items: Item[]) {
  let x0 = 1e9;
  let y0 = 1e9;
  let x1 = -1e9;
  let y1 = -1e9;
  const add = (x: number, y: number, e: number) => {
    x0 = Math.min(x0, x - e);
    y0 = Math.min(y0, y - e);
    x1 = Math.max(x1, x + e);
    y1 = Math.max(y1, y + e);
  };
  for (const { g, width } of items) {
    const e = (width ?? 0) / 2 + 2;
    if (g.k === 'p') for (let i = 0; i < g.pts.length; i += 2) add(g.pts[i], g.pts[i + 1], e);
    else if (g.k === 'r') {
      add(g.x, g.y, e);
      add(g.x + g.w, g.y + g.h, e);
    } else {
      const rx = g.k === 'c' ? g.r : g.rx;
      const ry = g.k === 'c' ? g.r : g.ry;
      add(g.x - rx, g.y - ry, e);
      add(g.x + rx, g.y + ry, e);
    }
  }
  return { x0, y0, x1, y1 };
}

/** Drops points that bend a line by less than `tol`. */
function thin(p: number[], tol: number): number[] {
  const n = p.length / 2;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const go = (a: number, b: number) => {
    const ax = p[2 * a];
    const ay = p[2 * a + 1];
    const dx = p[2 * b] - ax;
    const dy = p[2 * b + 1] - ay;
    const len = dx * dx + dy * dy;
    let worst = tol;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const px = p[2 * i] - ax;
      const py = p[2 * i + 1] - ay;
      const k = len ? Math.max(0, Math.min(1, (px * dx + py * dy) / len)) : 0;
      const d = Math.hypot(px - k * dx, py - k * dy);
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (at < 0) return;
    keep[at] = 1;
    go(a, at);
    go(at, b);
  };
  go(0, n - 1);
  return p.filter((_, i) => keep[i >> 1]);
}

const R = (v: number) => Math.round(v) + 0;
const r1 = (v: number) => Math.round(v * 10) / 10 + 0;

function emit({ g, fill, line, width }: Item): SceneShape {
  const look: { fill?: ScenePaint; line?: ScenePaint; width?: number } = {};
  if (fill && !(fill === 'ink' && !line)) look.fill = fill;
  if (line && !(line === 'ink' && g.k === 'p' && !g.closed)) look.line = line;
  if (line) look.width = r1(width ?? LINE);
  if (g.k === 'c') return { circle: [R(g.x), R(g.y), r1(g.r)], ...look };
  if (g.k === 'o') return { oval: [R(g.x), R(g.y), r1(g.rx), r1(g.ry)], ...look };
  if (g.k === 'r')
    return {
      rect: g.q ? [R(g.x), R(g.y), R(g.w), R(g.h), R(g.q)] : [R(g.x), R(g.y), R(g.w), R(g.h)],
      ...look,
    };
  const t = thin(g.pts, 0.7).map(R);
  const pts: number[] = [];
  for (let i = 0; i < t.length; i += 2) {
    const j = pts.length;
    if (j && pts[j - 2] === t[i] && pts[j - 1] === t[i + 1]) continue;
    pts.push(t[i], t[i + 1]);
  }
  if (g.closed && pts.length > 6 && pts[0] === pts.at(-2) && pts[1] === pts.at(-1)) pts.length -= 2;
  if (pts.length < 4) pts.push(pts[0] + 1, pts[1]);
  return { path: pts, ...(g.closed ? { closed: true } : {}), ...look };
}

/** An object fitted above a museum plinth. */
export function exhibit(name: string, src: string): Scene {
  const items = parse(src);
  const b = bounds(items);
  const bw = b.x1 - b.x0;
  const bh = b.y1 - b.y0;
  const k = Math.min(270 / bw, 204 / bh);
  const m = mul(move(W / 2 - ((b.x0 + b.x1) / 2) * k, FLOOR + 2 - b.y1 * k), [k, 0, 0, k, 0, 0]);
  const half = Math.max(78, Math.min(150, (bw * k) / 2 + 14));
  const plinth: Item[] = [
    {
      g: { k: 'r', x: W / 2 - half + 12, y: FLOOR + 12, w: 2 * half - 24, h: 40, q: 0 },
      fill: 'soft',
      line: 'ink',
      width: LINE,
    },
    {
      g: { k: 'r', x: W / 2 - half, y: FLOOR, w: 2 * half, h: 16, q: 4 },
      fill: 'paper',
      line: 'ink',
      width: LINE,
    },
  ];
  const fitted = items.map((it) => ({
    ...it,
    g: place(it.g, m),
    width: it.tube ? it.width! * k + 2 * LINE : it.thick ? it.width! * k : it.width,
  }));
  return {
    width: W,
    height: H,
    accent: 'clay',
    label: name,
    shapes: [...plinth, ...fitted].map(emit),
  };
}
