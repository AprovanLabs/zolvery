// Freehand drawings as short strings that fit in moves and state.
//
// A drawing is written in the 64 characters A-Z a-z 0-9 - _. Four give its
// width and height. Then each stroke opens with a mark for its width and its
// first point, and every later point is a step from the one before: two
// characters for a short step, five for a long one. Each drawing has one
// spelling, so equal drawings are equal strings.
import { refuse } from '../core';

/**
 * A freehand drawing packed into one short string, about two characters a
 * point. Store it in state or send it in a move as it is.
 */
export type Drawing = string;

/** One unbroken line of a drawing. */
export interface DrawingStroke {
  /** Drawn with the thick pen. */
  thick?: boolean;
  /** x and y in turn, in whole units from the top left. One point is a dot. */
  points: number[];
}

/** A drawing unpacked. Its shorter side is always 320 units. */
export interface DrawingShape {
  width: number;
  height: number;
  strokes: DrawingStroke[];
}

/** How much one drawing may hold. Give the same limits to `useSketchPad` and `readDrawing`. */
export interface DrawingLimits {
  /** Most characters, from 100 to 12000. Defaults to 4000. */
  size?: number;
  /** Most strokes, such as 1 for a drawing made in one line. Defaults to 300, the most. */
  strokes?: number;
}

/**
 * The measures of every drawing: its shorter side, the widths of the two
 * pens in the same units, the usual and largest `size`, and the most strokes.
 */
export const DRAWING = { side: 320, thin: 4, thick: 10, size: 4000, most: 12000, strokes: 300 };

const SIDE = 320;
const LONGEST = 800;
const LEAST = 100;
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const HEAD = 4;
const REACH = 30;
const LONG = 61;
const THIN = 62;
const THICK = 63;

function symbol(s: string, i: number): number {
  const c = s.charCodeAt(i);
  if (c >= 97 && c <= 122) return c - 71;
  if (c >= 65 && c <= 90) return c - 65;
  if (c >= 48 && c <= 57) return c + 4;
  return c === 45 ? 62 : c === 95 ? 63 : -1;
}

const pair = (n: number) => ABC[n >> 6] + ABC[n & 63];
function unpair(s: string, i: number): number {
  const a = symbol(s, i);
  const b = symbol(s, i + 1);
  return a < 0 || b < 0 ? -1 : a * 64 + b;
}

const within = (v: unknown, usual: number, least: number, most: number) =>
  typeof v === 'number' && !Number.isNaN(v)
    ? Math.max(least, Math.min(most, Math.floor(v)))
    : usual;

/** The limits that apply, with defaults filled in. */
export function limitsOf(l: DrawingLimits = {}): { size: number; strokes: number } {
  return {
    size: within(l.size, DRAWING.size, LEAST, DRAWING.most),
    strokes: within(l.strokes, DRAWING.strokes, 1, DRAWING.strokes),
  };
}

/** The size of a drawing `aspect` times as wide as tall. */
export function sizeFor(aspect: number): { width: number; height: number } {
  const a = aspect > 0 && Number.isFinite(aspect) ? aspect : 1;
  const long = Math.min(LONGEST, Math.round(SIDE * (a < 1 ? 1 / a : a)));
  return a < 1 ? { width: SIDE, height: long } : { width: long, height: SIDE };
}

export const headOf = (width: number, height: number) => pair(width) + pair(height);

/** One stroke in characters. Points must be whole and inside the drawing. */
export function writeStroke(thick: boolean, p: readonly number[]): string {
  let x = p[0];
  let y = p[1];
  let out = ABC[thick ? THICK : THIN] + pair(x) + pair(y);
  for (let i = 2; i + 1 < p.length; i += 2) {
    const dx = p[i] - x;
    const dy = p[i + 1] - y;
    if (!dx && !dy) continue;
    x = p[i];
    y = p[i + 1];
    out +=
      dx >= -REACH && dx <= REACH && dy >= -REACH && dy <= REACH
        ? ABC[dx + REACH] + ABC[dy + REACH]
        : ABC[LONG] + pair(x) + pair(y);
  }
  return out;
}

/** Walks a drawing and returns how many strokes it has, or -1 when it is malformed. */
function walk(s: string, most: number, into?: DrawingStroke[]): number {
  const n = s.length;
  if (n < HEAD || n > DRAWING.most) return -1;
  const w = unpair(s, 0);
  const h = unpair(s, 2);
  if (Math.min(w, h) !== SIDE || Math.max(w, h) > LONGEST) return -1;
  let count = 0;
  let x = 0;
  let y = 0;
  let points: number[] | null = null;
  let i = HEAD;
  while (i < n) {
    const c = symbol(s, i);
    if (c < 0) return -1;
    if (c < LONG) {
      const d = symbol(s, i + 1);
      if (!count || d < 0 || d >= LONG || (c === REACH && d === REACH)) return -1;
      x += c - REACH;
      y += d - REACH;
      i += 2;
    } else {
      const nx = unpair(s, i + 1);
      const ny = unpair(s, i + 3);
      i += 5;
      if (c === LONG) {
        if (!count || (Math.abs(nx - x) <= REACH && Math.abs(ny - y) <= REACH)) return -1;
      } else {
        if (++count > most) return -1;
        if (into) {
          points = [];
          into.push({ thick: c === THICK, points });
        }
      }
      x = nx;
      y = ny;
    }
    if (x < 0 || y < 0 || x > w || y > h) return -1;
    if (points) points.push(x, y);
  }
  return count;
}

/** An empty drawing. `aspect` is width over height, from 0.4 to 2.5, and 1 by default. */
export function blankDrawing(aspect = 1): Drawing {
  const { width, height } = sizeFor(aspect);
  return headOf(width, height);
}

/** Whether `value` is a well-formed drawing within `limits`. */
export function isDrawing(value: unknown, limits?: DrawingLimits): value is Drawing {
  if (typeof value !== 'string') return false;
  const l = limitsOf(limits);
  return value.length <= l.size && walk(value, l.strokes) >= 0;
}

/**
 * A drawing from a move's argument. Refuses anything malformed or over
 * `limits`. Blank drawings pass, so check `isBlankDrawing` to refuse those.
 */
export function readDrawing(value: unknown, limits?: DrawingLimits): Drawing {
  if (typeof value === 'string' && value.length > limitsOf(limits).size)
    refuse('That drawing is too large');
  if (!isDrawing(value, limits)) refuse("That drawing can't be read");
  return value;
}

/** Whether a drawing has no strokes. */
export function isBlankDrawing(drawing: Drawing): boolean {
  return drawing.length <= HEAD;
}

const unit = (v: number, max: number) => (v > 0 ? Math.min(max, Math.round(v)) : 0);

/**
 * Packs strokes into a drawing, for bots and tests. Points are rounded and
 * kept inside. The shorter side must be 320 and the longer at most 800.
 */
export function encodeDrawing({ width, height, strokes }: DrawingShape): Drawing {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    Math.min(width, height) !== SIDE ||
    Math.max(width, height) > LONGEST
  )
    throw new Error('A drawing is 320 units on its shorter side and at most 800 on its longer');
  let out = headOf(width, height);
  for (const s of strokes) {
    if (s.points.length < 2) continue;
    out += writeStroke(
      !!s.thick,
      s.points.map((v, i) => unit(v, i % 2 ? height : width)),
    );
  }
  return out;
}

/** The strokes of any well-formed drawing, or null. */
export function unpack(drawing: unknown): DrawingShape | null {
  if (typeof drawing !== 'string') return null;
  const strokes: DrawingStroke[] = [];
  if (walk(drawing, DRAWING.strokes, strokes) < 0) return null;
  return { width: unpair(drawing, 0), height: unpair(drawing, 2), strokes };
}

/** Unpacks a drawing into its size and strokes. Refuses a malformed one. */
export function decodeDrawing(drawing: Drawing): DrawingShape {
  return unpack(drawing) ?? refuse("That drawing can't be read");
}
