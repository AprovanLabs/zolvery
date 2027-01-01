// Scenes: pictures made of shapes that entries carry and the app draws.
import type { Scene, ScenePaint, SceneShape } from '../api';
import type { Accent } from '../ui/pieces';
import { decodeDrawing, unpack } from './drawing';
import { dayNumber } from './puzzle';

/** The most a scene may hold. */
export const SCENE = { shapes: 150, points: 3000, time: 12, text: 60, side: 4000 };

export const PAINTS: readonly ScenePaint[] = [
  'ink',
  'paper',
  'soft',
  'faint',
  'muted',
  'accent',
  'tint',
  'deep',
];

/** Each accent and its deep shade, as in `pieces.css`. */
export const ACCENTS: Record<Accent, [string, string]> = {
  sky: ['#7aa2ff', '#3059d4'],
  leaf: ['#8fd694', '#2c7a3f'],
  sand: ['#f5cf6b', '#8f6200'],
  rose: ['#ff9ec4', '#b8326a'],
  lilac: ['#c3a6ff', '#6a45c9'],
  sea: ['#6fd3e0', '#137584'],
  clay: ['#ff9a62', '#b04a14'],
  stone: ['#c9cfdc', '#4d5568'],
};

const PLAIN: Record<string, string> = {
  ink: '#161616',
  paper: '#ffffff',
  soft: '#eeeef1',
  faint: '#a1a1aa',
  muted: '#5c5c63',
};

/** The hex color of a paint. */
export function paintOf(p: ScenePaint, accent: Accent = 'sky'): string {
  const [a, deep] = ACCENTS[accent] ?? ACCENTS.sky;
  if (p === 'accent') return a;
  if (p === 'deep') return deep;
  if (p === 'tint') {
    let out = '#';
    for (let i = 1; i < 7; i += 2) {
      const v = Math.round(255 - (255 - Number.parseInt(a.slice(i, i + 2), 16)) * 0.24);
      out += (v < 16 ? '0' : '') + v.toString(16);
    }
    return out;
  }
  return PLAIN[p] ?? PLAIN.ink;
}

const num = (v: unknown, lo = -SCENE.side, hi = SCENE.side * 2): v is number =>
  typeof v === 'number' && v >= lo && v <= hi;
const nums = (v: unknown, lo: number, hi: number, least?: number) =>
  Array.isArray(v) &&
  v.length >= lo &&
  v.length <= hi &&
  v.every((n, i) => num(n, least !== undefined && i >= 2 ? least : -SCENE.side));
const obj = (v: unknown): v is Record<string, any> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number) => typeof v === 'string' && v.length <= max;
const paint = (v: unknown) => v === undefined || PAINTS.includes(v as ScenePaint);
const flag = (v: unknown) => v === undefined || typeof v === 'boolean';

const COMMON = ['fill', 'line', 'width', 'move', 'show'];
const KINDS: Record<string, string[]> = {
  circle: [],
  oval: [],
  rect: [],
  path: ['closed', 'smooth', 'trace'],
  text: ['at', 'size'],
  drawing: ['trace'],
};

/** Why a value isn't a scene, or null when it is one. */
export function sceneProblem(s: unknown): string | null {
  if (!obj(s) || !num(s.width, 10, SCENE.side) || !num(s.height, 10, SCENE.side))
    return `A scene needs a width and height from 10 to ${SCENE.side}`;
  if (Math.max(s.width, s.height) > 4 * Math.min(s.width, s.height))
    return 'A scene is at most four times as long as it is wide';
  for (const k of Object.keys(s))
    if (!['width', 'height', 'shapes', 'accent', 'label', 'time', 'loop'].includes(k))
      return `A scene has no ${k}`;
  if (s.accent !== undefined && !(typeof s.accent === 'string' && Object.hasOwn(ACCENTS, s.accent)))
    return 'Unknown scene accent';
  if (s.label !== undefined && !str(s.label, 120))
    return 'A scene label has at most 120 characters';
  if (s.time !== undefined && !num(s.time, 0, SCENE.time))
    return `A scene moves for at most ${SCENE.time} seconds`;
  if (!flag(s.loop)) return 'loop must be true or false';
  if (!Array.isArray(s.shapes) || s.shapes.length > SCENE.shapes)
    return `A scene has a list of at most ${SCENE.shapes} shapes`;
  let points = 0;
  for (const [i, h] of s.shapes.entries()) {
    const bad = (why: string) => `Shape ${i} of the scene ${why}`;
    if (!obj(h)) return bad('is not an object');
    const kinds = Object.keys(KINDS).filter((k) => h[k] !== undefined);
    if (kinds.length !== 1) return bad('needs one of circle, oval, rect, path, text, or drawing');
    const kind = kinds[0];
    for (const k of Object.keys(h))
      if (k !== kind && !COMMON.includes(k) && !KINDS[kind].includes(k))
        return bad(`has an unknown key ${k}`);
    if (!paint(h.fill) || !paint(h.line)) return bad(`takes paint from ${PAINTS.join(', ')}`);
    if (h.width !== undefined && !num(h.width, 0, 400)) return bad('has an invalid width');
    if (h.show !== undefined && !(nums(h.show, 2, 2) && h.show[0] <= h.show[1]))
      return bad('needs show as [from, to]');
    if (h.trace !== undefined && !(nums(h.trace, 2, 2) && h.trace[0] < h.trace[1]))
      return bad('needs trace as [from, to]');
    if (h.move !== undefined) {
      if (!nums(h.move, 3, 3 * 600) || h.move.length % 3) return bad('needs move as t, dx, dy');
      for (let j = 3; j < h.move.length; j += 3)
        if (h.move[j] < h.move[j - 3]) return bad('moves back in time');
      points += h.move.length / 3;
    }
    let ok = true;
    if (kind === 'circle') ok = nums(h.circle, 3, 3, 0);
    else if (kind === 'oval') ok = nums(h.oval, 4, 4, 0);
    else if (kind === 'rect') ok = nums(h.rect, 4, 5, 0);
    else if (kind === 'path') {
      ok = nums(h.path, 4, 2000) && h.path.length % 2 === 0 && flag(h.closed) && flag(h.smooth);
      if (ok) points += h.path.length / 2;
    } else if (kind === 'text')
      ok = str(h.text, SCENE.text) && nums(h.at, 2, 2) && (h.size === undefined || num(h.size, 1));
    else ok = !!unpack(h.drawing);
    if (!ok) return bad(`has an invalid ${kind}`);
    if (points > SCENE.points) return `A scene has at most ${SCENE.points} points`;
  }
  return null;
}

const r1 = (v: number) => Math.round(v * 10) / 10 + 0;

/** How far a shape has moved at `t` seconds. */
export function offsetAt(move: readonly number[] | undefined, t: number): [number, number] {
  if (!move || move.length < 3) return [0, 0];
  if (t <= move[0]) return [move[1], move[2]];
  for (let i = 3; i + 2 < move.length; i += 3) {
    if (t > move[i]) continue;
    const span = move[i] - move[i - 3];
    const k = span > 0 ? (t - move[i - 3]) / span : 1;
    return [
      move[i - 2] + (move[i + 1] - move[i - 2]) * k,
      move[i - 1] + (move[i + 2] - move[i - 1]) * k,
    ];
  }
  return [move[move.length - 2], move[move.length - 1]];
}

/** Whether a shape shows at `t` seconds. */
export const showsAt = (h: SceneShape, t: number) => !h.show || (t >= h.show[0] && t <= h.show[1]);

/** How much of a shape's line is drawn at `t` seconds, from 0 to 1. */
export function tracedAt(h: SceneShape, t: number): number {
  const span = 'trace' in h ? h.trace : undefined;
  if (!span) return 1;
  return Math.max(0, Math.min(1, (t - span[0]) / (span[1] - span[0])));
}

/** The length of a line through x and y in turn. */
export function lineLength(p: readonly number[]): number {
  let n = 0;
  for (let i = 2; i + 1 < p.length; i += 2) n += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
  return n;
}

/** The first `length` of a line through x and y in turn. */
export function cutLine(p: readonly number[], length: number): number[] {
  const out = [p[0], p[1]];
  let left = length;
  for (let i = 2; i + 1 < p.length; i += 2) {
    const dx = p[i] - p[i - 2];
    const dy = p[i + 1] - p[i - 1];
    const d = Math.hypot(dx, dy);
    if (d > left) {
      if (left > 0) out.push(r1(p[i - 2] + (dx * left) / d), r1(p[i - 1] + (dy * left) / d));
      break;
    }
    out.push(p[i], p[i + 1]);
    left -= d;
  }
  return out;
}

/** The fill, outline, and outline width a shape is drawn with. */
export function lookOf(s: Scene, h: SceneShape) {
  const open = ('path' in h && !h.closed) || 'drawing' in h;
  const fill = open ? undefined : (h.fill ?? (h.line && !('text' in h) ? undefined : 'ink'));
  const line = h.line ?? (open ? (h.fill ?? 'ink') : undefined);
  return { fill, line, width: h.width ?? Math.min(s.width, s.height) / 100 };
}

/**
 * A smooth path as cubic curves: for each piece, two control points and the
 * end. Starts at the first point.
 */
export function curves(p: readonly number[], closed: boolean): number[] {
  const n = p.length >> 1;
  const at = (i: number, k: number) =>
    p[2 * (closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i))) + k];
  const out: number[] = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    for (let k = 0; k < 2; k++) out.push(at(i, k) + (at(i + 1, k) - at(i - 1, k)) / 6);
    for (let k = 0; k < 2; k++) out.push(at(i + 1, k) - (at(i + 2, k) - at(i, k)) / 6);
    out.push(at(i + 1, 0), at(i + 1, 1));
  }
  return out;
}

// Sine and cosine from arithmetic alone, so rules and views agree.
function sinCos(deg: number): [number, number] {
  const sin = (d: number) => {
    let a = ((d % 360) + 360) % 360;
    let sign = 1;
    if (a >= 180) {
      a -= 180;
      sign = -1;
    }
    if (a > 90) a = 180 - a;
    const x = (a * Math.PI) / 180;
    const q = x * x;
    return sign * x * (1 - (q / 6) * (1 - (q / 20) * (1 - (q / 42) * (1 - q / 72))));
  };
  return [sin(deg), sin(deg + 90)];
}

/** Where to put a group of shapes. */
export interface Placement {
  /** Where the group's origin goes. */
  x?: number;
  y?: number;
  scale?: number;
  /** Mirrors left to right. */
  flip?: boolean;
  /** Degrees clockwise about the group's origin. */
  turn?: number;
  /** Replaces the fill of every shape. */
  fill?: ScenePaint;
}

/**
 * A copy of some shapes moved, scaled, mirrored, and turned, for putting a
 * picture together from parts. Draw each part around its own origin.
 */
export function placeShapes(shapes: readonly SceneShape[], o: Placement = {}): SceneShape[] {
  const k = o.scale ?? 1;
  const f = o.flip ? -1 : 1;
  const [sin, cos] = sinCos(o.turn ?? 0);
  const vec = (x: number, y: number): [number, number] => [
    (x * f * cos - y * sin) * k,
    (x * f * sin + y * cos) * k,
  ];
  const at = (x: number, y: number): [number, number] => {
    const v = vec(x, y);
    return [r1(v[0] + (o.x ?? 0)), r1(v[1] + (o.y ?? 0))];
  };
  const path = (p: readonly number[]) => {
    const out: number[] = [];
    for (let i = 0; i + 1 < p.length; i += 2) out.push(...at(p[i], p[i + 1]));
    return out;
  };
  const turned = !!o.turn && o.turn % 360 !== 0;
  return shapes.map((h) => {
    const base: {
      fill?: ScenePaint;
      line?: ScenePaint;
      width?: number;
      move?: number[];
      show?: [number, number];
    } = {};
    if (o.fill ?? h.fill) base.fill = o.fill ?? h.fill;
    if (h.line) base.line = h.line;
    if (h.width !== undefined) base.width = r1(h.width * k);
    if (h.show) base.show = [h.show[0], h.show[1]];
    if (h.move) {
      base.move = [];
      for (let i = 0; i + 2 < h.move.length; i += 3) {
        const v = vec(h.move[i + 1], h.move[i + 2]);
        base.move.push(h.move[i], r1(v[0]), r1(v[1]));
      }
    }
    if ('circle' in h)
      return { ...base, circle: [...at(h.circle[0], h.circle[1]), r1(h.circle[2] * k)] };
    if ('oval' in h) {
      const [x, y, rx, ry] = h.oval;
      if (!turned) return { ...base, oval: [...at(x, y), r1(rx * k), r1(ry * k)] };
      const p: number[] = [];
      for (let d = 0; d < 360; d += 30) {
        const [s, c] = sinCos(d);
        p.push(x + rx * c, y + ry * s);
      }
      return { ...base, path: path(p), closed: true, smooth: true };
    }
    if ('rect' in h) {
      const [x, y, w, ht, round] = h.rect;
      if (turned)
        return { ...base, path: path([x, y, x + w, y, x + w, y + ht, x, y + ht]), closed: true };
      const [ax, ay] = at(f < 0 ? x + w : x, y);
      return {
        ...base,
        rect: round
          ? [ax, ay, r1(w * k), r1(ht * k), r1(round * k)]
          : [ax, ay, r1(w * k), r1(ht * k)],
      };
    }
    if ('path' in h)
      return {
        ...base,
        path: path(h.path),
        ...(h.closed ? { closed: true } : {}),
        ...(h.smooth ? { smooth: true } : {}),
        ...(h.trace ? { trace: [h.trace[0], h.trace[1]] as [number, number] } : {}),
      };
    if ('text' in h)
      return {
        ...base,
        text: h.text,
        at: at(h.at[0], h.at[1]),
        ...(h.size ? { size: r1(h.size * k) } : {}),
      };
    return { ...h, ...base };
  });
}

/**
 * Thins a recorded track of t, x, y into a `move` for a shape drawn at the
 * track's first point. Keeps only the points that bend the track by more
 * than `slack`.
 */
export function sceneTrack(track: readonly number[], slack = 1): number[] {
  const n = Math.floor(track.length / 3);
  if (!n) return [];
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const todo: [number, number][] = [[0, n - 1]];
  while (todo.length) {
    const [a, b] = todo.pop()!;
    const span = track[3 * b] - track[3 * a];
    let worst = slack;
    let pick = -1;
    for (let i = a + 1; i < b; i++) {
      const k = span > 0 ? (track[3 * i] - track[3 * a]) / span : 0;
      const dx = track[3 * a + 1] + (track[3 * b + 1] - track[3 * a + 1]) * k - track[3 * i + 1];
      const dy = track[3 * a + 2] + (track[3 * b + 2] - track[3 * a + 2]) * k - track[3 * i + 2];
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > worst) {
        worst = d;
        pick = i;
      }
    }
    if (pick < 0) continue;
    keep[pick] = 1;
    todo.push([a, pick], [pick, b]);
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++)
    if (keep[i])
      out.push(
        Math.round(track[3 * i] * 100) / 100,
        r1(track[3 * i + 1] - track[1]),
        r1(track[3 * i + 2] - track[2]),
      );
  return out;
}

/** The x and y of a track of t, x, y, thinned, as a `path` that traces it. */
export function trackPath(track: readonly number[], slack = 1): number[] {
  const m = sceneTrack(track, slack);
  const out: number[] = [];
  for (let i = 0; i < m.length; i += 3) out.push(r1(track[1] + m[i + 1]), r1(track[2] + m[i + 2]));
  return out;
}

/**
 * How far the nearest line of a drawing passes from (x, y). Infinity for a
 * blank one. Also takes the points of one line, as `onStroke` gives them.
 */
export function inkGap(drawing: string | readonly number[], x: number, y: number): number {
  let best = Infinity;
  const strokes =
    typeof drawing === 'string' ? decodeDrawing(drawing).strokes : [{ points: drawing }];
  for (const { points: p } of strokes)
    for (let i = 0; i + 1 < p.length; i += 2) {
      const j = i + 3 < p.length ? i + 2 : i;
      const dx = p[j] - p[i];
      const dy = p[j + 1] - p[i + 1];
      const len = dx * dx + dy * dy;
      const k = len ? Math.max(0, Math.min(1, ((x - p[i]) * dx + (y - p[i + 1]) * dy) / len)) : 0;
      const gx = p[i] + dx * k - x;
      const gy = p[i + 1] + dy * k - y;
      best = Math.min(best, gx * gx + gy * gy);
    }
  return Math.sqrt(best);
}

/** Weeks since 1970 for a `YYYY-MM-DD` day. Weeks start on Monday, as weekly boards do. */
export const weekNumber = (day: string): number => Math.floor((dayNumber(day) + 3) / 7);
