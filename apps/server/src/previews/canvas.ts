// A small rasterizer for flat shapes, and a PNG encoder. No native code.
import { encodePng } from '../core/png';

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

/** Pixels of the last picture, kept for the next one so drawing needs no new memory. */
let spare: Buffer | undefined;

/** One picture at a time. `png` ends it. */
export class Canvas {
  /** Rows as PNG stores them: a zero filter byte, then RGB. */
  private readonly data: Buffer;
  private readonly stride: number;
  constructor(
    readonly width: number,
    readonly height: number,
    fill: Rgb,
  ) {
    this.stride = width * 3 + 1;
    const size = this.stride * height;
    this.data = spare?.length === size ? spare : Buffer.allocUnsafe(size);
    spare = undefined;
    const d = this.data;
    d[0] = 0;
    for (let i = 0; i < width * 3; i++) d[1 + i] = fill[i % 3];
    for (let y = 1; y < height; y++) d.copy(d, y * this.stride, 0, this.stride);
  }

  fill(s: Shape, [r, g, b]: Rgb) {
    const x0 = Math.max(0, Math.floor(s.box[0]) - 1);
    const y0 = Math.max(0, Math.floor(s.box[1]) - 1);
    const x1 = Math.min(this.width - 1, Math.ceil(s.box[2]) + 1);
    const y1 = Math.min(this.height - 1, Math.ceil(s.box[3]) + 1);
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

  /** Paints through a mask of coverage from 0 to 1, `w` wide, with its corner at `x0`, `y0`. */
  mask(cover: ArrayLike<number>, w: number, h: number, x0: number, y0: number, [r, g, b]: Rgb) {
    const d = this.data;
    for (let y = Math.max(0, -y0); y < h && y0 + y < this.height; y++) {
      const row = (y0 + y) * this.stride + 1;
      for (let x = Math.max(0, -x0); x < w && x0 + x < this.width; x++) {
        const a = Math.min(1, Math.abs(cover[y * w + x]));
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

  /** A shape with an ink outline and, when `drop` is set, a hard shadow. */
  inked(s: Shape, fill: Rgb, ink: Rgb, width: number, drop = 0) {
    if (drop) this.fill(moved(s, 0, drop), ink);
    this.fill(s, ink);
    this.fill(outset(s, -width), fill);
  }

  png(): Buffer {
    // Flat art compresses well unfiltered, and a low level keeps memory down.
    const out = encodePng(this.width, this.height, this.data, 3);
    spare = this.data;
    return out;
  }
}
