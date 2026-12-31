// Sets text from baked glyph outlines.
import { inflateSync } from 'node:zlib';
import type { Canvas, Rgb } from './canvas';
import { GLYPHS } from './glyphs';

export type Face = 'display' | 'body';
interface Baked {
  cap: number;
  glyphs: Record<string, number[]>;
  kern: Record<string, number>;
}
let faces: Record<Face, Baked> | undefined;
function face(f: Face): Baked {
  faces ??= JSON.parse(inflateSync(Buffer.from(GLYPHS, 'base64')).toString());
  return faces![f];
}

const EM = 1000;
const has = (f: Baked, ch: string) => Object.hasOwn(f.glyphs, ch);

/**
 * The characters of `s` these fonts can draw. Accents they lack are dropped.
 * Null when letters of another script would be lost.
 */
export function drawableText(s: string): string | null {
  const f = face('display');
  let out = '';
  for (const ch of s.normalize('NFC')) {
    if (/\s/.test(ch)) out += ' ';
    else if (has(f, ch)) out += ch;
    else {
      const base = ch.normalize('NFD').replace(/\p{M}/gu, '');
      if (base && [...base].every((c) => has(f, c))) out += base;
      else if (/[\p{L}\p{N}]/u.test(ch)) return null;
    }
  }
  return out.replace(/ +/g, ' ').trim();
}

function advances(f: Baked, chars: string[]) {
  return chars.map((ch, i) => (f.glyphs[ch]?.[0] ?? 0) + (f.kern[ch + (chars[i + 1] ?? '')] ?? 0));
}

/** Width in pixels. */
export const measure = (s: string, size: number, f: Face = 'display') =>
  (advances(face(f), [...s]).reduce((a, b) => a + b, 0) * size) / EM;

/** Height of capitals in pixels. */
export const capHeight = (size: number, f: Face = 'display') => (face(f).cap * size) / EM;

/** The largest size up to `size`, and no less than `least`, at which `s` fits in `width`. */
export function fit(s: string, width: number, size: number, least = size * 0.6, f?: Face) {
  const w = measure(s, size, f);
  return w <= width ? size : Math.max(least, Math.floor((size * width) / w));
}

/** `s` cut short with an ellipsis to fit `width`. */
export function cut(s: string, width: number, size: number, f?: Face) {
  if (measure(s, size, f) <= width) return s;
  const chars = [...s];
  while (chars.length > 1 && measure(`${chars.join('').trimEnd()}…`, size, f) > width) chars.pop();
  return `${chars.join('').trimEnd()}…`;
}

/** Breaks `s` into at most `most` lines. */
export function wrap(s: string, width: number, size: number, most: number, f?: Face) {
  const lines: string[] = [];
  let now = '';
  for (const word of s.split(' ')) {
    const next = now ? `${now} ${word}` : word;
    if (now && lines.length < most - 1 && measure(next, size, f) > width) {
      lines.push(now);
      now = word;
    } else now = next;
  }
  lines.push(now);
  return lines.map((l) => cut(l, width, size, f));
}

// Accumulates signed area per pixel, which sums along a row to coverage.
class Outline {
  readonly acc: Float32Array;
  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.acc = new Float32Array(w * h + 4);
  }

  edge(ax: number, ay: number, bx: number, by: number) {
    if (ay === by) return;
    const dir = ay < by ? 1 : -1;
    const [x0, y0, x1, y1] = dir > 0 ? [ax, ay, bx, by] : [bx, by, ax, ay];
    const slope = (x1 - x0) / (y1 - y0);
    const { acc, w } = this;
    let x = x0 + Math.max(0, -y0) * slope;
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(this.h, Math.ceil(y1)); y++) {
      const row = y * w;
      const dy = Math.min(y + 1, y1) - Math.max(y, y0);
      const next = x + slope * dy;
      const d = dy * dir;
      const lo = Math.min(x, next);
      const hi = Math.max(x, next);
      const a = Math.floor(lo);
      const b = Math.ceil(hi);
      if (b <= a + 1) {
        const mid = (x + next) / 2 - a;
        acc[row + a] += d - d * mid;
        acc[row + a + 1] += d * mid;
      } else {
        const s = 1 / (hi - lo);
        const fa = lo - a;
        const a0 = 0.5 * s * (1 - fa) * (1 - fa);
        const fb = hi - b + 1;
        const am = 0.5 * s * fb * fb;
        acc[row + a] += d * a0;
        if (b === a + 2) acc[row + a + 1] += d * (1 - a0 - am);
        else {
          const a1 = s * (1.5 - fa);
          acc[row + a + 1] += d * (a1 - a0);
          for (let i = a + 2; i < b - 1; i++) acc[row + i] += d * s;
          acc[row + b - 1] += d * (1 - (a1 + (b - a - 3) * s) - am);
        }
        acc[row + b] += d * am;
      }
      x = next;
    }
  }

  curve(ax: number, ay: number, cx: number, cy: number, bx: number, by: number) {
    const bend = Math.hypot(ax - 2 * cx + bx, ay - 2 * cy + by);
    const n = Math.max(1, Math.min(16, Math.ceil(Math.sqrt(bend * 1.5))));
    let [px, py] = [ax, ay];
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const u = 1 - t;
      const x = u * u * ax + 2 * u * t * cx + t * t * bx;
      const y = u * u * ay + 2 * u * t * cy + t * t * by;
      this.edge(px, py, x, y);
      [px, py] = [x, y];
    }
  }
}

export interface TextStyle {
  size: number;
  color: Rgb;
  face?: Face;
  align?: 'left' | 'center' | 'right';
  /** Shrinks and then cuts the text to this width. */
  width?: number;
  /** The smallest size shrinking may reach. */
  least?: number;
}

/** Draws one line with its baseline at `y`. Returns the width drawn. */
export function text(c: Canvas, s: string, x: number, y: number, o: TextStyle): number {
  const name = o.face ?? 'display';
  const f = face(name);
  let size = o.size;
  let line = s;
  if (o.width !== undefined) {
    size = fit(s, o.width, size, o.least ?? size * 0.7, name);
    line = cut(s, o.width, size, name);
  }
  const chars = [...line];
  const adv = advances(f, chars);
  const k = size / EM;
  const width = adv.reduce((a, b) => a + b, 0) * k;
  if (!width) return 0;
  const left = o.align === 'center' ? x - width / 2 : o.align === 'right' ? x - width : x;
  const pad = Math.ceil(size * 0.3) + 2;
  const ox = Math.floor(left) - pad;
  const oy = Math.floor(y - size * 1.15);
  const out = new Outline(Math.ceil(width) + pad * 2 + 2, Math.ceil(size * 1.6) + 2);
  const u = k * 2;
  let pen = left - ox;
  const base = y - oy;
  chars.forEach((ch, i) => {
    const g = f.glyphs[ch] ?? [0];
    let [gx, gy, sx, sy] = [0, 0, 0, 0];
    const X = (v: number) => pen + v * u;
    const Y = (v: number) => base - v * u;
    for (let j = 1; j < g.length; ) {
      const cmd = g[j++];
      if (cmd === 3) {
        out.edge(X(gx), Y(gy), X(sx), Y(sy));
        continue;
      }
      const nx = gx + g[j++];
      const ny = gy + g[j++];
      if (cmd === 0) {
        [sx, sy] = [nx, ny];
        [gx, gy] = [nx, ny];
      } else if (cmd === 1) {
        out.edge(X(gx), Y(gy), X(nx), Y(ny));
        [gx, gy] = [nx, ny];
      } else {
        const ex = nx + g[j++];
        const ey = ny + g[j++];
        out.curve(X(gx), Y(gy), X(nx), Y(ny), X(ex), Y(ey));
        [gx, gy] = [ex, ey];
      }
    }
    pen += adv[i] * k;
  });
  const { acc } = out;
  let sum = 0;
  for (let i = 0; i < acc.length; i++) {
    sum += acc[i];
    acc[i] = sum;
  }
  c.mask(acc, out.w, out.h, ox, oy, o.color);
  return width;
}
