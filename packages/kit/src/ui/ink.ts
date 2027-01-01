// The working side of a sketch pad: strokes in progress, history, and paths.
import {
  DRAWING,
  type Drawing,
  type DrawingLimits,
  type DrawingShape,
  type DrawingStroke,
  headOf,
  limitsOf,
  sizeFor,
  unpack,
  writeStroke,
} from '../play/drawing';

/** Raw points closer than this are skipped. */
const STEP = 1.5;
/** Most raw points in one stroke. */
const LONGEST_STROKE = 3000;
/** How far a simplified stroke may stray. Later values make room in a filling drawing. */
const SLACK = [1, 1.5, 2.2, 3];
/** Characters kept free before a drawing counts as full. */
const SPARE = 40;

const r1 = (v: number) => Math.round(v * 10) / 10;
const clamp = (v: number, max: number) => (v > 0 ? Math.min(max, v) : 0);

/** Fewer points, in whole units, that keep the shape of a line. */
export function simplify(p: readonly number[], slack: number): number[] {
  const n = p.length >> 1;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const todo = [0, n - 1];
  const limit = slack * slack;
  while (todo.length) {
    const b = todo.pop()!;
    const a = todo.pop()!;
    const ax = p[2 * a];
    const ay = p[2 * a + 1];
    const dx = p[2 * b] - ax;
    const dy = p[2 * b + 1] - ay;
    const len = dx * dx + dy * dy;
    let far = limit;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const px = p[2 * i] - ax;
      const py = p[2 * i + 1] - ay;
      const t = len ? clamp((px * dx + py * dy) / len, 1) : 0;
      const ex = px - t * dx;
      const ey = py - t * dy;
      const d = ex * ex + ey * ey;
      if (d > far) {
        far = d;
        at = i;
      }
    }
    if (at > 0) {
      keep[at] = 1;
      todo.push(a, at, at, b);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!keep[i]) continue;
    const x = Math.round(p[2 * i]);
    const y = Math.round(p[2 * i + 1]);
    const m = out.length;
    if (m && out[m - 2] === x && out[m - 1] === y) continue;
    out.push(x, y);
  }
  return out;
}

/** A path through raw points, for the stroke under way. */
export function rawPath(p: readonly number[]): string {
  if (p.length < 2) return '';
  let d = `M${r1(p[0])} ${r1(p[1])}`;
  if (p.length === 2) return `${d}h0.01`;
  for (let i = 2; i < p.length - 2; i += 2)
    d += `Q${r1(p[i])} ${r1(p[i + 1])} ${r1((p[i] + p[i + 2]) / 2)} ${r1((p[i + 1] + p[i + 3]) / 2)}`;
  return `${d}L${r1(p[p.length - 2])} ${r1(p[p.length - 1])}`;
}

/** A smooth path through the points of a stroke. Sharp turns stay corners. */
export function strokePath(p: readonly number[]): string {
  const n = p.length >> 1;
  if (!n) return '';
  let d = `M${p[0]} ${p[1]}`;
  if (n === 1) return `${d}h0.01`;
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
  for (let i = 1; i < n; i++) {
    const x0 = p[2 * i - 2];
    const y0 = p[2 * i - 1];
    const x1 = p[2 * i];
    const y1 = p[2 * i + 1];
    const k = Math.hypot(x1 - x0, y1 - y0) / 3;
    const from = tx[i - 1] || ty[i - 1];
    const to = tx[i] || ty[i];
    if (!from && !to) {
      d += `L${x1} ${y1}`;
      continue;
    }
    const c1x = from ? x0 + tx[i - 1] * k : x0 + (x1 - x0) / 3;
    const c1y = from ? y0 + ty[i - 1] * k : y0 + (y1 - y0) / 3;
    const c2x = to ? x1 - tx[i] * k : x1 - (x1 - x0) / 3;
    const c2y = to ? y1 - ty[i] * k : y1 - (y1 - y0) / 3;
    d += `C${r1(c1x)} ${r1(c1y)} ${r1(c2x)} ${r1(c2y)} ${x1} ${y1}`;
  }
  return d;
}

export const penWidth = (s: DrawingStroke) => (s.thick ? DRAWING.thick : DRAWING.thin);

/** The box around the ink of a drawing, with a margin. */
export function inkBox(d: DrawingShape): [number, number, number, number] {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const s of d.strokes)
    for (let i = 0; i < s.points.length; i += 2) {
      x0 = Math.min(x0, s.points[i]);
      x1 = Math.max(x1, s.points[i]);
      y0 = Math.min(y0, s.points[i + 1]);
      y1 = Math.max(y1, s.points[i + 1]);
    }
  if (x0 > x1) return [0, 0, d.width, d.height];
  // A lone dot or line keeps some room around it.
  const w = Math.max(x1 - x0 + 32, DRAWING.side / 2);
  const h = Math.max(y1 - y0 + 32, DRAWING.side / 2);
  return [r1((x0 + x1 - w) / 2), r1((y0 + y1 - h) / 2), w, h];
}

interface Line extends DrawingStroke {
  thick: boolean;
  raw: readonly number[];
  code: string;
}

interface Sheet {
  lines: Line[];
  level: number;
  spent: boolean;
}

const BLANK: Sheet = { lines: [], level: 0, spent: false };

function line(thick: boolean, raw: readonly number[], level: number): Line {
  const points = simplify(raw, SLACK[level]);
  return { thick, raw, points, code: writeStroke(thick, points) };
}
const sizeOf = (lines: Line[]) => lines.reduce((n, l) => n + l.code.length, 4);

export interface InkOptions extends DrawingLimits {
  aspect?: number | 'fill';
  initial?: Drawing | null;
  thick?: boolean;
}

/** A drawing being made, with its history. Listeners hear every finished change. */
export class Ink {
  width = DRAWING.side;
  height = DRAWING.side;
  thick = false;
  /** The stroke under way. */
  live: { thick: boolean; points: number[] } | null = null;
  drawing: Drawing = '';
  /** Hears each change the player makes. */
  onChange?: (d: Drawing) => void;
  /** Hears the stroke under way as it grows, and null when it ends. */
  onStroke?: (s: DrawingStroke | null) => void;
  private sheet = BLANK;
  private past: Sheet[] = [];
  private limits: { size: number; strokes: number };
  private options: InkOptions;
  private box: [number, number] | null = null;
  private listeners = new Set<() => void>();
  private version = 0;
  private checked = 0;

  constructor(options: InkOptions = {}, before?: Ink) {
    this.options = options;
    this.limits = limitsOf(options);
    if (before) {
      this.thick = before.thick;
      this.box = before.box;
    }
    if (options.thick !== undefined) this.thick = options.thick;
    const given = unpack(options.initial);
    if (given && options.initial!.length <= this.limits.size) {
      this.width = given.width;
      this.height = given.height;
      const lines = given.strokes.slice(0, this.limits.strokes).map((s) => ({
        thick: !!s.thick,
        raw: s.points,
        points: s.points,
        code: writeStroke(!!s.thick, s.points),
      }));
      this.sheet = { lines, level: 0, spent: false };
    } else this.shape();
    this.changed();
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };
  read = () => this.version;
  private changed(edited = false) {
    this.drawing = headOf(this.width, this.height) + this.sheet.lines.map((l) => l.code).join('');
    this.version++;
    for (const l of this.listeners) l();
    if (edited) this.onChange?.(this.drawing);
  }

  get strokes(): readonly DrawingStroke[] {
    return this.sheet.lines;
  }
  get empty() {
    return !this.sheet.lines.length;
  }
  get canUndo() {
    return this.past.length > 0;
  }
  /** Why no more ink goes on, or null. */
  get full(): 'strokes' | 'ink' | null {
    if (this.sheet.lines.length >= this.limits.strokes)
      return this.limits.strokes < DRAWING.strokes ? 'strokes' : 'ink';
    return this.sheet.spent ? 'ink' : null;
  }
  get fills() {
    return this.options.aspect === 'fill';
  }

  private shape() {
    const a = this.options.aspect;
    const s = sizeFor(a === 'fill' ? (this.box ? this.box[0] / this.box[1] : 1) : (a ?? 1));
    this.width = s.width;
    this.height = s.height;
  }

  /** Gives an untouched pad the shape of a box of `w` by `h` pixels. */
  fit(w: number, h: number) {
    if (!(w > 0 && h > 0)) return;
    this.box = [w, h];
    if (!this.fills || this.live || !this.empty || this.past.length) return;
    const was = this.drawing;
    this.shape();
    if (headOf(this.width, this.height) !== was) this.changed();
  }

  setThick(thick: boolean) {
    this.thick = thick;
    this.changed();
  }

  begin(x: number, y: number): boolean {
    if (this.live || this.full) return false;
    this.live = { thick: this.thick, points: [clamp(x, this.width), clamp(y, this.height)] };
    this.checked = 0;
    this.tell();
    return true;
  }

  /** Extends the stroke under way. False when nothing was added. */
  move(x: number, y: number): boolean {
    const s = this.live;
    if (!s) return false;
    const p = s.points;
    const n = p.length;
    if (n >= LONGEST_STROKE * 2) return false;
    const px = clamp(x, this.width);
    const py = clamp(y, this.height);
    if (Math.hypot(px - p[n - 2], py - p[n - 1]) < STEP) return false;
    p.push(px, py);
    // A stroke that can't fit even coarsely ends where the ink runs out.
    if (n - this.checked >= 48 && sizeOf(this.sheet.lines) + n > this.limits.size) {
      this.checked = n;
      if (!this.place(s)) {
        p.length = n;
        this.end();
        return false;
      }
    }
    this.tell();
    return true;
  }

  private tell() {
    if (this.live && this.onStroke)
      this.onStroke({ thick: this.live.thick, points: this.live.points.slice() });
  }
  private stop() {
    if (!this.live) return;
    this.live = null;
    this.onStroke?.(null);
  }

  /** The sheet with one more stroke, simplified further if needed, or null. */
  private place(s: { thick: boolean; points: number[] }): Sheet | null {
    const { lines, level } = this.sheet;
    const max = this.limits.size;
    for (let l = level; l < SLACK.length; l++) {
      const before = l === level ? lines : lines.map((o) => line(o.thick, o.raw, l));
      const next = [...before, line(s.thick, s.points, l)];
      const size = sizeOf(next);
      if (size <= max)
        return {
          lines: next,
          level: l,
          spent: l === SLACK.length - 1 && size > max - SPARE,
        };
    }
    return null;
  }

  end() {
    const s = this.live;
    if (!s) return;
    this.stop();
    let next = this.place(s);
    if (!next) {
      // Keep as much of the stroke as fits.
      const level = SLACK.length - 1;
      const before = this.sheet.lines.map((o) => line(o.thick, o.raw, level));
      const all = simplify(s.points, SLACK[level]);
      const room = this.limits.size - sizeOf(before);
      let cut = all.length;
      while (cut >= 2 && writeStroke(s.thick, all.slice(0, cut)).length > room)
        cut -= Math.max(2, (cut >> 3) & ~1);
      const kept = all.slice(0, Math.max(0, cut));
      const last = { thick: s.thick, raw: kept, points: kept, code: '' };
      if (kept.length) last.code = writeStroke(s.thick, kept);
      next = { lines: kept.length ? [...before, last] : before, level, spent: true };
    }
    this.put(next);
  }

  drop() {
    this.stop();
  }

  private put(sheet: Sheet) {
    this.past.push(this.sheet);
    this.sheet = sheet;
    this.changed(true);
  }

  undo = () => {
    this.stop();
    const was = this.past.pop();
    if (!was) return this.changed();
    this.sheet = was;
    this.changed(true);
  };

  /** Wipes the drawing. Undo brings it back. */
  clear = () => {
    this.stop();
    if (this.empty) return this.changed();
    this.put(BLANK);
  };

  /** Finishes any stroke under way and returns the drawing. */
  take = (): Drawing => {
    this.end();
    return this.drawing;
  };

  /** Starts a new, empty drawing with the same pen. */
  reset = () => {
    this.stop();
    this.past = [];
    this.sheet = BLANK;
    this.shape();
    this.changed();
  };
}
