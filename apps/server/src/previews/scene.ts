// Draws the last moment of a scene, as `zolvery/scene` draws it in the app.
import { createHash } from 'node:crypto';
import { type Scene, type SceneMark, sceneMarks } from 'zolvery/runtime';
import { BUDGET } from '../core/config';
import { resizeSquare, unpackPixels } from '../core/png';
import { band, Canvas, circle, Outline, outset, type Rgb, rect, rgb } from './canvas';
import { ART_SIDE } from './files';
import { capHeight, drawableText, fit, measure, text } from './text';

/** Pixels one scene may visit before the rest of its shapes are left out. */
const WORK = 12_000_000;
/** Largest and widest text drawn, in pixels. */
const LARGEST = 240;
const WIDEST = 1600;

/** Draws a scene scaled by `k` into the box at `left`, `top`. */
export function drawScene(
  c: Canvas,
  s: Scene,
  left: number,
  top: number,
  w: number,
  h: number,
  k: number,
) {
  drawMarks(c, sceneMarks(s, k), left, top, w, h, k);
}

/** Square RGB pixels a mark may show by name. */
export interface MarkImage {
  px: Uint8Array;
  side: number;
  /**
   * Set when `px` holds pixels with clear parts, as `Canvas.blend()` takes
   * them, still packed. Such a picture is laid over the rest, and the digest
   * tells it from every other.
   */
  clear?: string;
}

const view = (px: Uint8Array) => Buffer.from(px.buffer, px.byteOffset, px.byteLength);

/** A picture `gameArt()` stored. It stays packed until a size of it is missing. */
export function artImage(packed: Buffer): MarkImage {
  // Apart from Node's shared pool, which a few long-lived bytes would pin.
  const px = Buffer.allocUnsafeSlow(packed.length);
  packed.copy(px);
  return {
    px,
    side: ART_SIDE,
    clear: createHash('sha256').update(px).digest('base64').slice(0, 16),
  };
}

/**
 * Resized copies of clear pictures, since a board draws the same ones after
 * every tap. They fill one block in turn and start over at its end, writing
 * over the oldest, so that many games in turn need no new memory.
 */
const ROOM = BUDGET.widgets.artSizedBytes;
let block: Buffer | undefined;
let next = 0;
const resized = new Map<string, { at: number; px: Buffer }>();
/** The same, oldest first. */
const order: string[] = [];

/** The pixels of a clear picture at side `side`, good until the next call. */
function sized(img: MarkImage, side: number) {
  const key = `${img.clear}:${side}`;
  const have = resized.get(key);
  if (have) return have.px;
  const src = unpackPixels(view(img.px), img.side, 5, 4);
  const depth = src.length / (img.side * img.side);
  const n = side * side * depth;
  // One large copy would write over many others.
  if (n > ROOM / 8) return resizeSquare(src, img.side, side, depth);
  block ??= Buffer.allocUnsafeSlow(ROOM);
  // Copies from the last lap are the oldest and lie at or after `next`.
  const clearTo = (end: number) => {
    while (order.length) {
      const { at } = resized.get(order[0])!;
      if (at < next || at >= end) break;
      resized.delete(order.shift()!);
    }
  };
  if (next + n > ROOM) {
    clearTo(ROOM);
    next = 0;
  }
  clearTo(next + n);
  const px = resizeSquare(src, img.side, side, depth, block.subarray(next, next + n));
  resized.set(key, { at: next, px });
  order.push(key);
  next += n;
  return px;
}

const STAND_INS: Record<string, string> = {
  '→': '>',
  '←': '<',
  '✓': '',
  '✗': 'x',
  '✕': 'x',
  '≥': '>=',
  '≤': '<=',
};

/** What these fonts can draw of `s`, keeping the rest of a line that has odd letters. */
function legible(s: string) {
  const all = drawableText(s);
  if (all !== null && all.length === s.trim().length) return all;
  let out = '';
  for (const ch of s) out += STAND_INS[ch] ?? (/\s/.test(ch) ? ' ' : (drawableText(ch) ?? ''));
  return out.replace(/ +/g, ' ').trim();
}

/** A PNG of a laid out picture `w` by `h` points, on white, `k` pixels to the point. */
export function drawPicture(
  marks: readonly SceneMark[],
  w: number,
  h: number,
  k: number,
  images: ReadonlyMap<string, MarkImage> = new Map(),
): Buffer {
  const W = Math.round(w * k);
  const H = Math.round(h * k);
  const c = new Canvas(W, H, [255, 255, 255]);
  drawMarks(c, marks, 0, 0, W, H, k, images);
  return c.png();
}

/** Draws marks scaled by `k` into the box at `left`, `top`. */
export function drawMarks(
  c: Pick<Canvas, 'mask' | 'within'> & Partial<Canvas>,
  marks: readonly SceneMark[],
  left: number,
  top: number,
  w: number,
  h: number,
  k: number,
  images?: ReadonlyMap<string, MarkImage>,
) {
  const cover = new Float32Array(w * h);
  let work = WORK;
  const area = (p: readonly number[][], pad: number) => {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const path of p)
      for (let i = 0; i + 1 < path.length; i += 2) {
        x0 = Math.min(x0, path[i]);
        x1 = Math.max(x1, path[i]);
        y0 = Math.min(y0, path[i + 1]);
        y1 = Math.max(y1, path[i + 1]);
      }
    x0 = Math.max(0, Math.floor(x0 - pad));
    y0 = Math.max(0, Math.floor(y0 - pad));
    x1 = Math.min(w, Math.ceil(x1 + pad));
    y1 = Math.min(h, Math.ceil(y1 + pad));
    return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
  };

  const stroke = (paths: number[][], width: number, color: Rgb) => {
    const r = Math.max(0.5, width / 2);
    const box = area(paths, r + 1);
    if (!box) return;
    cover.fill(0, 0, box.w * box.h);
    work -= box.w * box.h;
    for (const p of paths)
      for (let i = 0; i + 1 < p.length; i += 2) {
        const j = i + 3 < p.length ? i + 2 : i;
        if (j === i && i > 0) break;
        const [ax, ay, bx, by] = [p[i] - box.x, p[i + 1] - box.y, p[j] - box.x, p[j + 1] - box.y];
        const dx = bx - ax;
        const dy = by - ay;
        const span = dx * dx + dy * dy || 1;
        const reach = r + 0.5;
        const y0 = Math.max(0, Math.floor(Math.min(ay, by) - reach));
        const y1 = Math.min(box.h - 1, Math.ceil(Math.max(ay, by) + reach));
        for (let y = y0; y <= y1; y++) {
          const py = y + 0.5;
          // Only the stretch of the line near this row matters.
          let [from, to] = [Math.min(ax, bx), Math.max(ax, bx)];
          if (Math.abs(dy) > 1) {
            const t0 = Math.max(0, Math.min(1, (py - reach - ay) / dy));
            const t1 = Math.max(0, Math.min(1, (py + reach - ay) / dy));
            from = Math.min(ax + dx * t0, ax + dx * t1);
            to = Math.max(ax + dx * t0, ax + dx * t1);
          }
          const x0 = Math.max(0, Math.floor(from - reach));
          const x1 = Math.min(box.w - 1, Math.ceil(to + reach));
          work -= Math.max(1, x1 - x0);
          for (let x = x0; x <= x1; x++) {
            const at = y * box.w + x;
            if (cover[at] >= 1) continue;
            const px = x + 0.5 - ax;
            const qy = py - ay;
            const t = Math.max(0, Math.min(1, (px * dx + qy * dy) / span));
            const ex = px - t * dx;
            const ey = qy - t * dy;
            const d = ex * ex + ey * ey;
            if (d >= reach * reach) continue;
            const a = Math.min(1, reach - Math.sqrt(d));
            if (a > cover[at]) cover[at] = a;
          }
        }
        if (work < 0) break;
      }
    c.mask(cover, box.w, box.h, left + box.x, top + box.y, color);
  };

  c.within(left, top, w, h, () => {
    for (const m of marks) {
      if (work < 0) break;
      if (images && (m.box || m.disc)) {
        const cv = c as Canvas;
        const [x, y, bw, bh, r] = m.disc
          ? [m.disc[0] - m.disc[2], m.disc[1] - m.disc[2], m.disc[2] * 2, m.disc[2] * 2, 0]
          : m.box!;
        const [X, Y, BW, BH] = [left + x * k, top + y * k, bw * k, bh * k];
        const shape = m.disc ? circle(X + BW / 2, Y + BH / 2, BW / 2) : rect(X, Y, BW, BH, r * k);
        work -= BW * BH * 0.5 + 20;
        if (m.image) {
          const img = images.get(m.image);
          const side = Math.round(BW);
          const [ix, iy] = [Math.round(X), Math.round(Y)];
          if (img?.clear) {
            if (side >= 4 && side <= Math.max(w, h))
              cv.blend(sized(img, side), side, ix, iy, m.alpha, m.fill ? rgb(m.fill) : undefined);
            continue;
          }
          if (img && side >= 4 && ix >= 0 && iy >= 0 && ix + side <= w && iy + side <= h) {
            const src = view(img.px);
            cv.paste(resizeSquare(src, img.side, side), side, ix, iy, shape);
          }
          continue;
        }
        const lw = m.line ? m.width * k : 0;
        if (lw > 0 && m.fill) cv.inked(shape, rgb(m.fill), rgb(m.line!), lw);
        else if (lw > 0) cv.fill(band(outset(shape, -lw / 2), lw), rgb(m.line!));
        else if (m.fill) cv.fill(shape, rgb(m.fill));
        continue;
      }
      if (images && m.text) {
        const t = m.text;
        const words = legible(t.text);
        if (!words || !m.fill) continue;
        const face = t.face ?? 'body';
        const most = Math.min(WIDEST, (t.width ?? WIDEST / k) * k);
        const size = fit(
          words,
          most + 1,
          Math.min(LARGEST, t.size * k),
          Math.max(6, t.size * k * 0.75),
          face,
        );
        if (size < 6) continue;
        work -= Math.min(most, measure(words, size, face)) * size * 2;
        text(c as Canvas, words, left + t.x * k, top + t.y * k + capHeight(size, face) / 2, {
          size,
          face,
          align: t.align ?? 'center',
          color: rgb(m.fill),
          width: most + 1,
          least: size,
        });
        continue;
      }
      if (m.text) {
        const words = drawableText(m.text.text);
        if (!words || !m.fill) continue;
        const size = fit(words, WIDEST, Math.min(LARGEST, m.text.size * k), 1, 'body');
        if (size < 6) continue;
        const wide = measure(words, size, 'body');
        const x = left + m.text.x * k;
        const y = top + m.text.y * k;
        if (x + wide / 2 < left || x - wide / 2 > left + w || y + size < top || y - size > top + h)
          continue;
        work -= wide * size * 2;
        text(c as Canvas, words, x, y + capHeight(size, 'body') / 2, {
          size,
          face: 'body',
          align: 'center',
          color: rgb(m.fill),
        });
        continue;
      }
      const paths = m.paths.map((p) => p.map((v) => v * k));
      if (m.fill) {
        const box = area(paths, 1);
        if (box) {
          work -= box.w * box.h * 2;
          const out = new Outline(box.w + 1, box.h);
          for (const p of paths)
            for (let i = 0; i + 1 < p.length; i += 2) {
              const j = i + 3 < p.length ? i + 2 : 0;
              out.reach(p[i] - box.x, p[i + 1] - box.y, p[j] - box.x, p[j + 1] - box.y);
            }
          c.mask(out.cover(), out.w, out.h, left + box.x, top + box.y, rgb(m.fill));
        }
      }
      if (m.line && m.width > 0) stroke(paths, m.width * k, rgb(m.line));
    }
  });
}

interface Coat {
  cover: Uint8Array;
  w: number;
  h: number;
  x: number;
  y: number;
  color: Rgb;
}

/** Shapes already worked out, since a board in play draws the same pieces after every tap. */
const stencils = new Map<string, { coats: Coat[]; bytes: number }>();
const STENCIL_BYTES = 2 * 1024 * 1024;
let held = 0;

/** Draws the shapes `marks` makes in a square `side` wide, working them out once for each `key`. */
export function drawStencil(
  c: Canvas,
  key: string,
  marks: () => readonly SceneMark[],
  left: number,
  top: number,
  side: number,
  k: number,
) {
  const id = `${side}:${key}`;
  let coats = stencils.get(id)?.coats;
  if (!coats) {
    const made: Coat[] = [];
    const keep = {
      within: (_x: number, _y: number, _w: number, _h: number, draw: () => void) => draw(),
      mask(cover: ArrayLike<number>, w: number, h: number, x: number, y: number, color: Rgb) {
        const out = new Uint8Array(w * h);
        for (let i = 0; i < out.length; i++)
          out[i] = Math.round(Math.min(1, Math.abs(cover[i])) * 255);
        made.push({ cover: out, w, h, x, y, color });
      },
    };
    drawMarks(keep, marks(), 0, 0, side, side, k);
    coats = made;
    const bytes = made.reduce((n, m) => n + m.cover.length, 0);
    if (bytes <= STENCIL_BYTES / 8) {
      stencils.set(id, { coats, bytes });
      held += bytes;
      for (const [k, old] of stencils) {
        if (held <= STENCIL_BYTES) break;
        stencils.delete(k);
        held -= old.bytes;
      }
    }
  }
  c.within(left, top, side, side, () => {
    for (const m of coats) c.mask(m.cover, m.w, m.h, left + m.x, top + m.y, m.color, 255);
  });
}
