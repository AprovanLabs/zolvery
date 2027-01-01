// The geometry shared by everything that draws scenes and drawings.
import type { Scene, SceneShape } from '../api';
import { check, isNum } from '../runtime/check';
import type { PieceArt } from '../widget';
import { DRAWING, type DrawingStroke, unpack } from './drawing';
import { curves, lookOf, offsetAt, paintOf, showsAt } from './scene';

export const penWidth = (s: DrawingStroke) => (s.thick ? DRAWING.thick : DRAWING.thin);

/** The size of a scene's text. */
export const textSize = (s: Scene, h: { size?: number }) =>
  h.size ?? Math.min(s.width, s.height) / 14;

/**
 * A smooth line through the points of a stroke, as cubic curves in the form
 * `curves` gives. Sharp turns stay corners.
 */
export function strokeCurves(p: readonly number[]): number[] {
  const n = p.length >> 1;
  // The direction the curve leaves each point in, or none at a corner.
  const tx = new Float64Array(n);
  const ty = new Float64Array(n);
  for (let i = 1; i < n - 1; i++) {
    const ax = p[2 * i] - p[2 * i - 2];
    const ay = p[2 * i + 1] - p[2 * i - 1];
    const bx = p[2 * i + 2] - p[2 * i];
    const by = p[2 * i + 3] - p[2 * i + 1];
    const la = Math.hypot(ax, ay);
    const lb = Math.hypot(bx, by);
    if (!la || !lb || (ax * bx + ay * by) / (la * lb) < 0.35) continue;
    const x = ax / la + bx / lb;
    const y = ay / la + by / lb;
    const l = Math.hypot(x, y);
    tx[i] = x / l;
    ty[i] = y / l;
  }
  const out: number[] = [];
  for (let i = 1; i < n; i++) {
    const x0 = p[2 * i - 2];
    const y0 = p[2 * i - 1];
    const x1 = p[2 * i];
    const y1 = p[2 * i + 1];
    const k = Math.hypot(x1 - x0, y1 - y0) / 3;
    const from = tx[i - 1] || ty[i - 1];
    const to = tx[i] || ty[i];
    out.push(
      from ? x0 + tx[i - 1] * k : x0 + (x1 - x0) / 3,
      from ? y0 + ty[i - 1] * k : y0 + (y1 - y0) / 3,
      to ? x1 - tx[i] * k : x1 - (x1 - x0) / 3,
      to ? y1 - ty[i] * k : y1 - (y1 - y0) / 3,
      x1,
      y1,
    );
  }
  return out;
}

/** Whether piece `i` of `strokeCurves` is a straight line. */
export function isStraight(p: readonly number[], c: readonly number[], i: number): boolean {
  const [x0, y0, x1, y1] = [p[i * 2], p[i * 2 + 1], p[i * 2 + 2], p[i * 2 + 3]];
  const j = i * 6;
  return (
    c[j] === x0 + (x1 - x0) / 3 &&
    c[j + 1] === y0 + (y1 - y0) / 3 &&
    c[j + 2] === x1 - (x1 - x0) / 3 &&
    c[j + 3] === y1 - (y1 - y0) / 3
  );
}

function flatten(x: number, y: number, c: readonly number[], pieces: number): number[] {
  const out = [x, y];
  for (let i = 0; i < c.length; i += 6) {
    for (let k = 1; k <= pieces; k++) {
      const u = k / pieces;
      const v = 1 - u;
      for (let j = 0; j < 2; j++)
        out.push(
          v * v * v * (j ? y : x) +
            3 * v * v * u * c[i + j] +
            3 * v * u * u * c[i + 2 + j] +
            u * u * u * c[i + 4 + j],
        );
    }
    x = c[i + 4];
    y = c[i + 5];
  }
  return out;
}

/** A path as straight pieces. */
export function flatPath(
  p: readonly number[],
  closed = false,
  smooth = false,
  pieces = 8,
): readonly number[] {
  if (!smooth || p.length <= 4) return closed ? [...p, p[0], p[1]] : p;
  return flatten(p[0], p[1], curves(p, closed), pieces);
}

/** One mark of a still scene, in the scene's units. Colors are hex. */
export interface SceneMark {
  fill?: string;
  line?: string;
  width: number;
  /** Outlines as straight pieces, x and y in turn. */
  paths: readonly number[][];
  /** `width` bounds the text, and `align` says which end of it `x` is. */
  text?: {
    text: string;
    x: number;
    y: number;
    size: number;
    face?: 'display' | 'body';
    align?: 'left' | 'center' | 'right';
    width?: number;
  };
  /** A rounded box or a disc in place of `paths`. Its line lies inside the edge. */
  box?: [x: number, y: number, w: number, h: number, round: number];
  disc?: [x: number, y: number, r: number];
  /** A picture the host holds, such as an avatar, drawn in `box` or `disc`. A figure's body takes `fill`. */
  image?: string;
  /** How strongly a picture with clear parts shows, from 0 to 1. */
  alpha?: number;
}

export function oval(x: number, y: number, rx: number, ry: number, n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * 2 * Math.PI;
    out.push(x + rx * Math.cos(a), y + ry * Math.sin(a));
  }
  return out;
}

export function box(x: number, y: number, w: number, h: number, round = 0): number[] {
  const r = Math.min(round, w / 2, h / 2);
  if (r <= 0) return [x, y, x + w, y, x + w, y + h, x, y + h, x, y];
  const out: number[] = [];
  const corners = [
    [x + w - r, y + r],
    [x + w - r, y + h - r],
    [x + r, y + h - r],
    [x + r, y + r],
  ];
  corners.forEach(([cx, cy], i) => {
    for (let k = 0; k <= 6; k++) {
      const a = ((i - 1 + k / 6) * Math.PI) / 2;
      out.push(cx + r * Math.cos(a), cy + r * Math.sin(a));
    }
  });
  out.push(out[0], out[1]);
  return out;
}

/**
 * The last moment of a scene as plain marks, for drawing it without SVG.
 * `scale` is how many pixels one unit takes, which sets how finely curves bend.
 */
export function sceneMarks(s: Scene, scale = 1): SceneMark[] {
  const t = s.time ?? 0;
  const out: SceneMark[] = [];
  const sides = (r: number) => Math.max(12, Math.min(72, Math.ceil(r * scale * 1.5)));
  const color = (p: SceneShape['fill']) => (p ? paintOf(p, s.accent) : undefined);
  for (const h of s.shapes) {
    if (!showsAt(h, t)) continue;
    const look = lookOf(s, h);
    const [dx, dy] = offsetAt(h.move, t);
    const base = { fill: color(look.fill), line: color(look.line), width: look.width };
    const add = (paths: (readonly number[])[], width = base.width) =>
      out.push({
        ...base,
        width,
        paths: paths.map((p) => p.map((v, i) => v + (i % 2 ? dy : dx))),
      });
    if ('circle' in h) {
      const [x, y, r] = h.circle;
      add([oval(x, y, r, r, sides(r))]);
    } else if ('oval' in h) {
      const [x, y, rx, ry] = h.oval;
      add([oval(x, y, rx, ry, sides(Math.max(rx, ry)))]);
    } else if ('rect' in h) add([box(...(h.rect as [number, number, number, number]))]);
    else if ('path' in h) {
      const pieces = h.path.length > 200 ? 3 : 8;
      add([flatPath(h.path, h.closed, h.smooth, pieces)]);
    } else if ('text' in h)
      out.push({
        ...base,
        paths: [],
        text: { text: h.text, x: h.at[0] + dx, y: h.at[1] + dy, size: textSize(s, h) },
      });
    else {
      const d = unpack(h.drawing);
      if (!d) continue;
      const [kx, ky] = [s.width / d.width, s.height / d.height];
      const byWidth = new Map<number, number[][]>();
      for (const st of d.strokes) {
        if (st.points.length < 2) continue;
        const w = (h.width ?? penWidth(st)) * ((kx + ky) / 2);
        const p =
          st.points.length > 4
            ? flatten(st.points[0], st.points[1], strokeCurves(st.points), 4)
            : st.points;
        const list = byWidth.get(w) ?? [];
        list.push(p.map((v, i) => v * (i % 2 ? ky : kx)));
        byWidth.set(w, list);
      }
      for (const [w, paths] of byWidth) add(paths, w);
    }
  }
  return out;
}

const PATH_MOST = 2000;
const ARITY: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, Q: 4, Z: 0 };
export const inArtBox = (v: unknown): v is number => isNum(v) && v >= -50 && v <= 150;

/** Reads a path into commands with their numbers. Throws on anything else. */
export function readPath(d: unknown): [command: string, ...n: number[]][] {
  check(typeof d === 'string' && d.length <= PATH_MOST, 'A path is short text');
  const tokens = d.match(/[A-Za-z]|-?(?:\d+\.?\d*|\.\d+)|[^\s,]/g) ?? [];
  check(tokens[0] === 'M', 'A path starts with M');
  const out: [string, ...number[]][] = [];
  let i = 0;
  let cmd = 'M';
  while (i < tokens.length) {
    if (Object.hasOwn(ARITY, tokens[i])) cmd = tokens[i++];
    else check(cmd !== 'Z' && out.length, `Paths take only ${Object.keys(ARITY).join(', ')}`);
    const n = tokens.slice(i, i + ARITY[cmd]).map(Number);
    check(n.length === ARITY[cmd] && n.every(inArtBox), `Invalid numbers after ${cmd} in a path`);
    i += n.length;
    out.push([cmd, ...n]);
    if (cmd === 'M') cmd = 'L';
  }
  return out;
}

/** A path of `readPath` as straight pieces. */
function flatArt(d: string, pieces: number): number[][] {
  const out: number[][] = [];
  let p: number[] = [];
  let [x, y] = [0, 0];
  for (const [c, ...n] of readPath(d)) {
    if (c === 'M') {
      [x, y] = n;
      p = [x, y];
      out.push(p);
      continue;
    }
    if (c === 'Z') {
      [x, y] = p;
      p.push(x, y);
      continue;
    }
    if (c === 'C' || c === 'Q') {
      const [ax, ay] = [x, y];
      const [bx, by] =
        c === 'C' ? [n[0], n[1]] : [ax + ((n[0] - ax) * 2) / 3, ay + ((n[1] - ay) * 2) / 3];
      [x, y] = n.slice(-2);
      const [cx, cy] =
        c === 'C' ? [n[2], n[3]] : [x + ((n[0] - x) * 2) / 3, y + ((n[1] - y) * 2) / 3];
      for (let i = 1; i <= pieces; i++) {
        const t = i / pieces;
        const u = 1 - t;
        const [k0, k1, k2, k3] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
        p.push(k0 * ax + k1 * bx + k2 * cx + k3 * x, k0 * ay + k1 * by + k2 * cy + k3 * y);
      }
      continue;
    }
    if (c === 'H') x = n[0];
    else if (c === 'V') y = n[0];
    else [x, y] = n;
    p.push(x, y);
  }
  return out;
}

/** The width of the ink around a drawn piece, in its 100-unit box. */
export const ART_LINE = 5.5;

/** A piece's drawing as plain marks in the given colors. `dark` pieces show their seams. */
export function artMarks(
  art: PieceArt,
  { fill, ink, detail, dark }: { fill: string; ink: string; detail: string; dark: boolean },
): SceneMark[] {
  const out: SceneMark[] = [];
  for (const l of art) {
    const paint = l.paint ?? 'body';
    if (paint === 'seam' && !dark) continue;
    const paths = l.d
      ? flatArt(l.d, 10)
      : l.rect
        ? [box(...(l.rect as [number, number, number, number, number?]))]
        : l.circle
          ? [oval(l.circle[0], l.circle[1], l.circle[2], l.circle[2], 40)]
          : [];
    const own = paint === 'body' ? ink : detail;
    if (l.stroke) out.push({ line: own, width: l.stroke, paths });
    else if (paint === 'body') out.push({ fill, line: ink, width: ART_LINE, paths });
    else out.push({ fill: detail, width: 0, paths });
  }
  return out;
}
