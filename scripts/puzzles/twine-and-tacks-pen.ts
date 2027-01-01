// A tiny pen for writing one-line drawings as text, on a 100 by 100 sheet.
//
//   20,30           a point the line curves through
//   20,30!          a sharp corner
//   o(x,y,r[,ry])   a loop, entered from wherever the pen is
//   a(x,y,rx,ry,from,to)  an arc; 0 degrees points right and 90 down
//   s(x,y,r0,r1,from,to)  a spiral
//   w(x,y,n,amp)    n waves from the pen to x,y
//   z(x,y,n,amp)    n zigzags
//   l(x,y,n,r)      n loops, like cursive e's
//   *(x,y,r,n[,in]) a star or burst with n points
//   [a|b|c|d]       one choice for each of the four hands

export interface Pt {
  x: number;
  y: number;
  sharp?: boolean;
}

const rad = (d: number) => (d * Math.PI) / 180;

export function choose(src: string, hand: number): string {
  return src.replace(/\[([^\]]*)\]/g, (_, body: string) => {
    const all = body.split('|');
    return ` ${all[hand % all.length]} `;
  });
}

/** How a hand treats the strokes it is given. */
export interface Style {
  /** Every corner sharp and curves cut into facets. */
  faceted?: boolean;
  /** Every corner rounded off. */
  soft?: boolean;
  /** Scales small loops such as eyes and buttons. */
  loops?: number;
  /** Leaves out strokes shorter than this. */
  drop?: number;
  /** Hops straight to the next stroke instead of walking back over ink. */
  direct?: boolean;
}

export function trace(src: string, hand = 0, style: Style = {}): Pt[] {
  const pts: Pt[] = [];
  const tokens = choose(src, hand).match(/[a-z*]\([^)]*\)|\S+/g) ?? [];
  const last = () => pts[pts.length - 1];
  const add = (x: number, y: number, corner = false) => {
    const sharp = style.faceted || (corner && !style.soft);
    const p = last();
    if (p && Math.hypot(p.x - x, p.y - y) < 0.01) {
      if (sharp) p.sharp = true;
      return;
    }
    pts.push({ x, y, sharp });
  };
  const arc = (cx: number, cy: number, rx: number, ry: number, a: number, b: number, k = 1) => {
    const n = Math.max(2, Math.ceil(Math.abs(b - a) / (style.faceted ? 50 : 20)));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const d = rad(a + (b - a) * t);
      const s = 1 + (k - 1) * t;
      add(cx + Math.cos(d) * rx * s, cy + Math.sin(d) * ry * s);
    }
  };
  for (const tok of tokens) {
    const m = /^([a-z*])\(([^)]*)\)$/.exec(tok);
    if (!m) {
      const q = /^(-?[\d.]+),(-?[\d.]+)(!?)$/.exec(tok);
      if (!q) throw new Error(`Can't read ${tok} in ${src}`);
      add(+q[1], +q[2], !!q[3]);
      continue;
    }
    const v = m[2].split(',').map(Number);
    if (v.some(Number.isNaN)) throw new Error(`Can't read ${tok}`);
    const p = last() ?? { x: v[0], y: v[1] };
    const dx = v[0] - p.x;
    const dy = v[1] - p.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const along = (t: number, off: number, sharp = false) =>
      add(p.x + dx * t - uy * off, p.y + dy * t + ux * off, sharp);
    switch (m[1]) {
      case 'o': {
        const k = v[2] <= 9 ? (style.loops ?? 1) : 1;
        const [x, y] = v;
        const rx = v[2] * k;
        const ry = (v[3] ?? v[2]) * k;
        const a = last() ? (Math.atan2((p.y - y) / ry, (p.x - x) / rx) * 180) / Math.PI : -90;
        arc(x, y, rx, ry, a, a + 360);
        break;
      }
      case 'a':
        arc(v[0], v[1], v[2], v[3], v[4], v[5]);
        break;
      case 's':
        arc(v[0], v[1], v[2], v[2], v[4], v[5], v[3] / v[2]);
        break;
      case 'w': {
        const n = v[2] * 8;
        for (let i = 1; i <= n; i++) along(i / n, Math.sin((i / 8) * 2 * Math.PI) * v[3]);
        break;
      }
      case 'z': {
        add(p.x, p.y, true);
        const n = v[2] * 2;
        for (let i = 1; i < n; i++) along(i / n, (i % 2 ? -1 : 1) * v[3], true);
        along(1, 0, true);
        break;
      }
      case 'l': {
        const n = v[2] * 14;
        const r = v[3];
        for (let i = 1; i <= n; i++) {
          const t = i / n;
          const d = t * v[2] * 2 * Math.PI;
          add(
            p.x + dx * t + ux * Math.sin(d) * r * 1.2 - -uy * (1 - Math.cos(d)) * r,
            p.y + dy * t + uy * Math.sin(d) * r * 1.2 - ux * (1 - Math.cos(d)) * r,
          );
        }
        break;
      }
      case '*': {
        const [x, y, r, n, inner = 0.45, turn = -90] = v;
        for (let i = 0; i <= n * 2; i++) {
          const d = rad(turn + (i * 180) / n);
          const k = i % 2 ? r * inner : r;
          add(x + Math.cos(d) * k, y + Math.sin(d) * k, true);
        }
        break;
      }
      default:
        throw new Error(`Unknown ${tok}`);
    }
  }
  return smooth(pts);
}

/** A Catmull-Rom curve through the points, broken at sharp ones. */
export function smooth(pts: Pt[], step = 1.5): Pt[] {
  const out: Pt[] = [pts[0]];
  const n = pts.length;
  for (let i = 0; i < n - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const k = Math.max(1, Math.ceil(len / step));
    const tangent = (j: number): [number, number] => {
      const c = pts[j];
      if (c.sharp || j === 0 || j === n - 1) return [0, 0];
      const p = pts[j - 1];
      const q = pts[j + 1];
      const l1 = Math.hypot(c.x - p.x, c.y - p.y) || 1;
      const l2 = Math.hypot(q.x - c.x, q.y - c.y) || 1;
      const tx = (c.x - p.x) / l1 + (q.x - c.x) / l2;
      const ty = (c.y - p.y) / l1 + (q.y - c.y) / l2;
      const t = Math.hypot(tx, ty) || 1;
      return [tx / t, ty / t];
    };
    let [ax, ay] = tangent(i);
    let [bx, by] = tangent(i + 1);
    const ux = (b.x - a.x) / (len || 1);
    const uy = (b.y - a.y) / (len || 1);
    if (!ax && !ay) [ax, ay] = [ux, uy];
    if (!bx && !by) [bx, by] = [ux, uy];
    const h = len / 3;
    for (let s = 1; s <= k; s++) {
      const t = s / k;
      const u = 1 - t;
      const f = (p0: number, p1: number, p2: number, p3: number) =>
        u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
      out.push({
        x: f(a.x, a.x + ax * h, b.x - bx * h, b.x),
        y: f(a.y, a.y + ay * h, b.y - by * h, b.y),
        sharp: s === k && b.sharp,
      });
    }
  }
  return out;
}

const gap = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

function bridge(a: Pt, b: Pt): Pt[] {
  const k = Math.max(1, Math.ceil(gap(a, b) / 1.5));
  return Array.from({ length: k }, (_, i) => ({
    x: a.x + ((b.x - a.x) * (i + 1)) / k,
    y: a.y + ((b.y - a.y) * (i + 1)) / k,
  }));
}

/**
 * Joins strokes parted by `;` into one line. The pen walks back over ink it
 * has laid to reach each next stroke by the shortest hop.
 */
const lengthOf = (p: Pt[]) => p.reduce((n, q, i) => (i ? n + gap(p[i - 1], q) : 0), 0);

export function draw(src: string, hand = 0, style: Style = {}): Pt[] {
  const all = choose(src, hand)
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => trace(s, 0, style));
  const longest = Math.max(...all.map(lengthOf));
  const parts = style.drop
    ? all.filter((p) => lengthOf(p) >= Math.min(style.drop!, longest * 0.6))
    : all;
  let line: Pt[] = parts.shift()!.slice();
  while (parts.length) {
    // Distance back along the line from the pen, thinned for speed.
    const back: number[] = new Array(line.length).fill(0);
    for (let i = line.length - 2; i >= 0; i--) back[i] = back[i + 1] + gap(line[i], line[i + 1]);
    let best = { cost: Infinity, part: 0, from: 0, at: 0 };
    parts.forEach((p, part) => {
      const closed = gap(p[0], p[p.length - 1]) < 2;
      const ends = p.map((_, i) => i).filter((i) => i % 3 === 0 || i === p.length - 1);
      for (const at of ends)
        for (let from = line.length - 1; from >= 0; from -= style.direct ? line.length : 3) {
          const inner = !closed && at > 0 && at < p.length - 1 ? 12 : 0;
          const cost = gap(line[from], p[at]) * 4 + back[from] * 0.15 + inner;
          if (cost < best.cost) best = { cost, part, from, at };
        }
    });
    const [p] = parts.splice(best.part, 1);
    const closed = gap(p[0], p[p.length - 1]) < 2;
    const next = closed
      ? [...p.slice(best.at), ...p.slice(1, best.at + 1)]
      : best.at === 0
        ? p
        : best.at === p.length - 1
          ? p.slice().reverse()
          : [...p.slice(0, best.at + 1).reverse(), ...p.slice(1)];
    const walk = line.slice(best.from, -1).reverse();
    line = [...line, ...walk, ...bridge(line[best.from], next[0]), ...next.slice(1)];
  }
  return line;
}
