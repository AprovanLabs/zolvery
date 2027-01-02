// A small rasterizer for flat shapes, and a PNG encoder. No native code.
import { encodePixels, encodePng } from '../core/png';

export type Rgb = readonly [number, number, number];
export const rgb = (hex: string): Rgb => {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
/** `share` of `a` over `b`. */
export const mix = (a: Rgb, b: Rgb, share: number): Rgb => [
  a[0] * share + b[0] * (1 - share),
  a[1] * share + b[1] * (1 - share),
  a[2] * share + b[2] * (1 - share),
];

const len = (x: number, y: number) => Math.sqrt(x * x + y * y);

/** Distance from a point to a shape's edge, negative inside, with the box that holds it. */
export interface Shape {
  box: readonly [number, number, number, number];
  at(x: number, y: number): number;
}

export const circle = (cx: number, cy: number, r: number): Shape => ({
  box: [cx - r, cy - r, cx + r, cy + r],
  at: (x, y) => len(x - cx, y - cy) - r,
});

export function rect(x: number, y: number, w: number, h: number, r = 0): Shape {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const k = Math.min(r, w / 2, h / 2);
  const hw = w / 2 - k;
  const hh = h / 2 - k;
  return {
    box: [x, y, x + w, y + h],
    at(px, py) {
      const dx = Math.abs(px - cx) - hw;
      const dy = Math.abs(py - cy) - hh;
      return (dx > 0 && dy > 0 ? len(dx, dy) : Math.max(dx, dy)) - k;
    },
  };
}

/** A line with round ends. */
export function line(x0: number, y0: number, x1: number, y1: number, width: number): Shape {
  const r = width / 2;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const span = dx * dx + dy * dy || 1;
  return {
    box: [Math.min(x0, x1) - r, Math.min(y0, y1) - r, Math.max(x0, x1) + r, Math.max(y0, y1) + r],
    at(x, y) {
      const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / span));
      return len(x - x0 - t * dx, y - y0 - t * dy) - r;
    },
  };
}

export function polygon(points: readonly (readonly [number, number])[]): Shape {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return {
    box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
    at(x, y) {
      let best = Infinity;
      let inside = false;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [ax, ay] = points[j];
        const [bx, by] = points[i];
        const dx = bx - ax;
        const dy = by - ay;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
        const ex = x - ax - t * dx;
        const ey = y - ay - t * dy;
        best = Math.min(best, ex * ex + ey * ey);
        if (ay > y !== by > y && x < ax + ((y - ay) * dx) / dy) inside = !inside;
      }
      return inside ? -Math.sqrt(best) : Math.sqrt(best);
    },
  };
}

const grow = (b: Shape['box'], d: number, dx = 0, dy = 0) =>
  [b[0] - d + dx, b[1] - d + dy, b[2] + d + dx, b[3] + d + dy] as const;

/** The shape grown outward by `d`, which also rounds its corners. */
export const outset = (s: Shape, d: number): Shape => ({
  box: grow(s.box, d),
  at: (x, y) => s.at(x, y) - d,
});
export const moved = (s: Shape, dx: number, dy: number): Shape => ({
  box: grow(s.box, 0, dx, dy),
  at: (x, y) => s.at(x - dx, y - dy),
});
/** A band of `width` centered on the shape's edge. */
export const band = (s: Shape, width: number): Shape => ({
  box: grow(s.box, width / 2),
  at: (x, y) => Math.abs(s.at(x, y)) - width / 2,
});
export const union = (...all: Shape[]): Shape => ({
  box: [
    Math.min(...all.map((s) => s.box[0])),
    Math.min(...all.map((s) => s.box[1])),
    Math.max(...all.map((s) => s.box[2])),
    Math.max(...all.map((s) => s.box[3])),
  ],
  at: (x, y) => {
    let d = Infinity;
    for (const s of all) d = Math.min(d, s.at(x, y));
    return d;
  },
});

/** Accumulates signed area per pixel, which sums along a row to coverage. */
export class Outline {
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

  /** An edge that may reach outside. What lies left or right of the sides is pressed onto them. */
  reach(ax: number, ay: number, bx: number, by: number) {
    if (ay === by) return;
    const w = this.w;
    const cuts = [0];
    for (const side of [0, w]) {
      const k = (side - ax) / (bx - ax);
      if (k > 0 && k < 1) cuts.push(k);
    }
    cuts.sort((p, q) => p - q);
    cuts.push(1);
    const X = (k: number) => Math.max(0, Math.min(w, ax + (bx - ax) * k));
    for (let i = 1; i < cuts.length; i++) {
      const [p, q] = [cuts[i - 1], cuts[i]];
      this.edge(X(p), ay + (by - ay) * p, X(q), ay + (by - ay) * q);
    }
  }

  /** The coverage of each pixel. Ends the outline. */
  cover(): Float32Array {
    const { acc } = this;
    let sum = 0;
    for (let i = 0; i < acc.length; i++) {
      sum += acc[i];
      acc[i] = sum;
    }
    return acc;
  }
}

/** Pixels of the last picture, kept for the next one so drawing needs no new memory. */
let spare: Buffer | undefined;

/** One picture at a time. `png` ends it. */
export class Canvas {
  /** Rows as PNG stores them: a zero filter byte, then RGB. */
  private readonly data: Buffer;
  private readonly stride: number;
  private clip: readonly [number, number, number, number];
  constructor(
    readonly width: number,
    readonly height: number,
    fill: Rgb,
  ) {
    this.stride = width * 3 + 1;
    this.clip = [0, 0, width, height];
    const size = this.stride * height;
    this.data = spare?.length === size ? spare : Buffer.allocUnsafe(size);
    spare = undefined;
    const d = this.data;
    d[0] = 0;
    for (let i = 0; i < width * 3; i++) d[1 + i] = fill[i % 3];
    for (let y = 1; y < height; y++) d.copy(d, y * this.stride, 0, this.stride);
  }

  /** Keeps what `draw` paints inside a box of whole pixels. */
  within(x: number, y: number, w: number, h: number, draw: () => void) {
    const was = this.clip;
    this.clip = [
      Math.max(was[0], x),
      Math.max(was[1], y),
      Math.min(was[2], x + w),
      Math.min(was[3], y + h),
    ];
    try {
      draw();
    } finally {
      this.clip = was;
    }
  }

  fill(s: Shape, [r, g, b]: Rgb) {
    const x0 = Math.max(this.clip[0], Math.floor(s.box[0]) - 1);
    const y0 = Math.max(this.clip[1], Math.floor(s.box[1]) - 1);
    const x1 = Math.min(this.clip[2] - 1, Math.ceil(s.box[2]) + 1);
    const y1 = Math.min(this.clip[3] - 1, Math.ceil(s.box[3]) + 1);
    const d = this.data;
    for (let y = y0; y <= y1; y++) {
      const row = y * this.stride + 1;
      for (let x = x0; x <= x1; x++) {
        let i = row + x * 3;
        const far = s.at(x + 0.5, y + 0.5);
        const a = 0.5 - far;
        // No edge lies nearer than this, so the pixels up to it are alike.
        const run = Math.min(x1 - x, Math.floor(Math.abs(far) - 1));
        if (a <= 0) {
          if (run > 0) x += run;
        } else if (a >= 1) {
          for (let k = Math.max(0, run); k >= 0; k--, i += 3) {
            d[i] = r;
            d[i + 1] = g;
            d[i + 2] = b;
          }
          if (run > 0) x += run;
        } else {
          d[i] += (r - d[i]) * a;
          d[i + 1] += (g - d[i + 1]) * a;
          d[i + 2] += (b - d[i + 2]) * a;
        }
      }
    }
  }

  /** Paints through a mask of coverage from 0 to `full`, `w` wide, with its corner at `x0`, `y0`. */
  mask(
    cover: ArrayLike<number>,
    w: number,
    h: number,
    x0: number,
    y0: number,
    [r, g, b]: Rgb,
    full = 1,
  ) {
    const d = this.data;
    const [left, top, right, bottom] = this.clip;
    for (let y = Math.max(0, top - y0); y < h && y0 + y < bottom; y++) {
      const row = (y0 + y) * this.stride + 1;
      for (let x = Math.max(0, left - x0); x < w && x0 + x < right; x++) {
        const a = Math.min(1, Math.abs(cover[y * w + x]) / full);
        if (a <= 0.004) continue;
        const i = row + (x0 + x) * 3;
        d[i] += (r - d[i]) * a;
        d[i + 1] += (g - d[i + 1]) * a;
        d[i + 2] += (b - d[i + 2]) * a;
      }
    }
  }

  /** Lays square RGB pixels at `x0`, `y0`, only inside `clip` when given. */
  paste(px: Uint8Array, side: number, x0: number, y0: number, clip?: Shape) {
    const src = Buffer.from(px.buffer, px.byteOffset, px.byteLength);
    const d = this.data;
    for (let y = 0; y < side; y++) {
      const row = (y0 + y) * this.stride + 1 + x0 * 3;
      if (!clip) {
        src.copy(d, row, y * side * 3, (y + 1) * side * 3);
        continue;
      }
      for (let x = 0; x < side; x++) {
        const a = Math.min(1, 0.5 - clip.at(x0 + x + 0.5, y0 + y + 0.5));
        if (a <= 0) continue;
        const i = row + x * 3;
        const j = (y * side + x) * 3;
        for (let k = 0; k < 3; k++) d[i + k] += (src[j + k] - d[i + k]) * a;
      }
    }
  }

  /**
   * Lays square RGBA pixels, their colors multiplied by alpha, over what is
   * drawn at `x0`, `y0`. A fifth byte in each pixel says how much `tint` it takes.
   */
  blend(px: Uint8Array, side: number, x0: number, y0: number, alpha = 1, tint?: Rgb) {
    const d = this.data;
    const [left, top, right, bottom] = this.clip;
    const depth = px.length / (side * side);
    const f = alpha / 255;
    const [tr, tg, tb] = (tint ?? [0, 0, 0]).map((v) => v * f);
    const [xa, xb] = [Math.max(0, left - x0), Math.min(side, right - x0)];
    for (let y = Math.max(0, top - y0); y < side && y0 + y < bottom; y++) {
      const row = (y0 + y) * this.stride + 1 + x0 * 3;
      for (let x = xa; x < xb; x++) {
        const j = (y * side + x) * depth;
        const a = px[j + 3];
        if (!a) continue;
        const i = row + x * 3;
        const keep = 1 - a * f;
        const t = depth === 5 ? px[j + 4] : 0;
        d[i] = Math.min(255, px[j] * alpha + tr * t + d[i] * keep + 0.5);
        d[i + 1] = Math.min(255, px[j + 1] * alpha + tg * t + d[i + 1] * keep + 0.5);
        d[i + 2] = Math.min(255, px[j + 2] * alpha + tb * t + d[i + 2] * keep + 0.5);
      }
    }
  }

  /** A shape with an ink outline and, when `drop` is set, a hard shadow. */
  inked(s: Shape, fill: Rgb, ink: Rgb, width: number, drop = 0) {
    if (drop) this.fill(moved(s, 0, drop), ink);
    this.fill(s, ink);
    this.fill(outset(s, -width), fill);
  }

  /** The RGB pixels, without filter bytes. */
  pixels(): Buffer {
    const out = Buffer.allocUnsafe(this.width * this.height * 3);
    for (let y = 0; y < this.height; y++)
      this.data.copy(out, y * this.width * 3, y * this.stride + 1, (y + 1) * this.stride);
    spare = this.data;
    return out;
  }

  png(): Buffer {
    // Flat art compresses well unfiltered, and a low level keeps memory down.
    const out = encodePng(this.width, this.height, this.data, 3);
    spare = this.data;
    return out;
  }
}

/** A square PNG of what `draw` paints on a canvas `side` across, cut to `shape`. */
export function shaped(side: number, ground: Rgb, shape: Shape, draw: (c: Canvas) => void) {
  const c = new Canvas(side, side, ground);
  draw(c);
  const px = c.pixels();
  const out = Buffer.alloc(side * side * 4);
  for (let p = 0; p < side * side; p++) {
    const x = p % side;
    const a = Math.max(0, Math.min(1, 0.5 - shape.at(x + 0.5, (p - x) / side + 0.5)));
    if (!a) continue;
    px.copy(out, p * 4, p * 3, p * 3 + 3);
    out[p * 4 + 3] = Math.round(a * 255);
  }
  return encodePixels(out, side, side, true);
}

/**
 * A square PNG of what `draw` paints over nothing, trimmed to fit. `draw` gets a canvas
 * twice `side`. Painting on black and on white gives each pixel's cover.
 */
export function cutout(side: number, draw: (c: Canvas) => void): Buffer {
  const big = side * 2;
  const on = (ground: Rgb) => {
    const c = new Canvas(big, big, ground);
    draw(c);
    return c.pixels();
  };
  const dark = on([0, 0, 0]);
  const light = on([255, 255, 255]);
  const cover = new Float32Array(big * big);
  let [x0, y0, x1, y1] = [big, big, 0, 0];
  for (let p = 0; p < cover.length; p++) {
    const i = p * 3;
    const through = light[i] - dark[i] + light[i + 1] - dark[i + 1] + light[i + 2] - dark[i + 2];
    const a = Math.max(0, Math.min(1, 1 - through / 765));
    cover[p] = a;
    if (a < 0.05) continue;
    const x = p % big;
    const y = (p - x) / big;
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x + 1);
    y1 = Math.max(y1, y + 1);
  }
  const span = Math.max(1, x1 - x0, y1 - y0);
  const k = span / side;
  const left = (x0 + x1 - span) / 2;
  const top = (y0 + y1 - span) / 2;
  const rows = Buffer.alloc((side * 4 + 1) * side);
  // Four samples a pixel, each already weighted by its cover.
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const sum = [0, 0, 0, 0];
      for (let n = 0; n < 4; n++) {
        const sx = Math.floor(left + (x + 0.25 + (n % 2) / 2) * k);
        const sy = Math.floor(top + (y + 0.25 + (n >> 1) / 2) * k);
        if (sx < 0 || sy < 0 || sx >= big || sy >= big) continue;
        const p = sy * big + sx;
        for (let c = 0; c < 3; c++) sum[c] += dark[p * 3 + c];
        sum[3] += cover[p];
      }
      if (sum[3] <= 0) continue;
      const o = y * (side * 4 + 1) + 1 + x * 4;
      for (let c = 0; c < 3; c++) rows[o + c] = Math.min(255, Math.round(sum[c] / sum[3]));
      rows[o + 3] = Math.round((sum[3] / 4) * 255);
    }
  return encodePng(side, side, rows, 6, true);
}
