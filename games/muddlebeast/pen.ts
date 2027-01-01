// Short ways to write the shapes creatures and places are drawn with.
import { type Placement, placeShapes, type ScenePaint, type SceneShape } from 'zolvery';

export type S = SceneShape;
export type Paint = ScenePaint;
export type At = [x: number, y: number];

/** Outline width in the units parts are drawn in. */
const INK = 4.5;

const look = (fill: Paint | null, line: Paint | null, width = INK) => ({
  ...(fill ? { fill } : {}),
  ...(line ? { line, width } : {}),
});

export const dot = (x: number, y: number, r: number, fill: Paint = 'ink'): S => ({
  circle: [x, y, r],
  ...(fill === 'ink' ? {} : { fill }),
});
export const ball = (x: number, y: number, r: number, fill: Paint = 'paper', w = INK): S => ({
  circle: [x, y, r],
  ...look(fill, 'ink', w),
});
export const egg = (
  x: number,
  y: number,
  rx: number,
  ry: number,
  fill: Paint = 'paper',
  w = INK,
): S => ({ oval: [x, y, rx, ry], ...look(fill, 'ink', w) });
export const patch = (x: number, y: number, rx: number, ry: number, fill: Paint = 'tint'): S => ({
  oval: [x, y, rx, ry],
  fill,
});
export const box = (
  x: number,
  y: number,
  wd: number,
  ht: number,
  r: number,
  fill: Paint = 'paper',
  w = INK,
): S => ({ rect: r ? [x, y, wd, ht, r] : [x, y, wd, ht], ...look(fill, 'ink', w) });
export const slab = (x: number, y: number, wd: number, ht: number, r: number, fill: Paint): S => ({
  rect: r ? [x, y, wd, ht, r] : [x, y, wd, ht],
  fill,
});

/** A rounded closed shape. */
export const blob = (fill: Paint | null, ...path: number[]): S => ({
  path,
  closed: true,
  smooth: true,
  ...look(fill, 'ink'),
});
/** A rounded patch without an outline. */
export const wash = (fill: Paint, ...path: number[]): S => ({
  path,
  closed: true,
  smooth: true,
  fill,
});
/** A closed shape with corners. */
export const cut = (fill: Paint | null, ...path: number[]): S => ({
  path,
  closed: true,
  ...look(fill, 'ink'),
});
/** A flat patch with corners. */
export const flat = (fill: Paint, ...path: number[]): S => ({ path, closed: true, fill });
/** A curved line. */
export const line = (...path: number[]): S => ({ path, smooth: true, line: 'ink', width: INK });
/** A line with corners. */
export const bend = (...path: number[]): S => ({ path, line: 'ink', width: INK });

/** The same shape with another outline. */
export const pen = (h: S, width: number, color: Paint = 'ink'): S => ({
  ...h,
  line: color,
  width,
});
export const fine = (h: S) => pen(h, 3);
export const thin = (...path: number[]) => pen(line(...path), 3);

/** An outlined limb along a curve. */
export const tube = (fill: Paint, w: number, ...path: number[]): S[] => [
  pen(line(...path), w + INK * 2),
  pen(line(...path), w, fill),
];
export const rod = (fill: Paint, w: number, ...path: number[]): S[] => [
  pen(bend(...path), w + INK * 2),
  pen(bend(...path), w, fill),
];

export const at = (shapes: S[], x: number, y: number, o: Placement = {}) =>
  placeShapes(shapes, { x, y, ...o });

/** A shape and its mirror image, `gap` either side of the middle. */
export const pair = (shapes: S[], gap = 0, y = 0, turn = 0): S[] => [
  ...at(shapes, -gap, y, { flip: true, turn: -turn }),
  ...at(shapes, gap, y, { turn }),
];

const rad = (d: number) => (d * Math.PI) / 180;

/** Points along an ellipse, in degrees clockwise from the right. */
export function arc(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  from: number,
  to: number,
  n = 6,
): number[] {
  const out: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = rad(from + ((to - from) * i) / n);
    out.push(cx + rx * Math.cos(a), cy + ry * Math.sin(a));
  }
  return out;
}

/** A star, or with `n` large and `inner` close, a scalloped ring. */
export function star(cx: number, cy: number, outer: number, inner: number, n = 5, squash = 1) {
  const out: number[] = [];
  for (let i = 0; i < n * 2; i++) {
    const a = rad(-90 + (i * 180) / n);
    const r = i % 2 ? inner : outer;
    out.push(cx + r * Math.cos(a), cy + r * squash * Math.sin(a));
  }
  return out;
}

/** A leaf or petal from (x, y) reaching `len` along `deg`. */
export function leaf(x: number, y: number, len: number, wd: number, deg: number): number[] {
  const c = Math.cos(rad(deg));
  const s = Math.sin(rad(deg));
  const p = (u: number, v: number) => [x + c * u - s * v, y + s * u + c * v];
  return [
    ...p(0, 0),
    ...p(0, 0),
    ...p(len * 0.35, -wd),
    ...p(len * 0.72, -wd * 0.7),
    ...p(len, 0),
    ...p(len, 0),
    ...p(len * 0.72, wd * 0.7),
    ...p(len * 0.35, wd),
  ];
}

/** Doubles a point so a rounded shape keeps a corner there. */
export const k = (x: number, y: number): number[] => [x, y, x, y];

/** A cloud-like ring of `n` bumps around an ellipse. */
export function puffs(cx: number, cy: number, rx: number, ry: number, n: number, bump = 0.16) {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i * 360) / n;
    const d = 360 / n;
    const p = (deg: number, s: number) => [
      cx + rx * s * Math.cos(rad(deg)),
      cy + ry * s * Math.sin(rad(deg)),
    ];
    out.push(
      ...p(a, 1 - bump * 0.5),
      ...p(a + d * 0.25, 1 + bump * 0.6),
      ...p(a + d * 0.75, 1 + bump * 0.6),
    );
  }
  return out;
}
