// The shapes, colors, and text measures mini layouts are drawn with.
import { ANIMALS, animalArts, animalHex, animalOf, animalSvg } from '../../animals';
import {
  FIGURE_PAINTS,
  FIGURES,
  figureSvg,
  isFigure,
  type LayeredFigure,
  NATURAL,
} from '../../figures';
import type { MiniColor, MiniMark, MiniTone } from '../../mini';
import { isRed, rankLabel, suitOf } from '../../play/cards';
import { dominoHalves } from '../../play/dominoes';
import { artMarks, type SceneMark } from '../../play/outline';
import { ACCENTS } from '../../play/scene';
import type { Accent } from '../../ui/pieces';
import type { PieceArt } from '../../widget';
import { type ArtTone, type Face, isColor, isHex, type Piece } from './check';

export const INK = '#161616';
export const PAPER = '#ffffff';
export const HOLD = '#ffd84d';
export const RULE = '#dcdce0';
export const SOFT = '#eeeef1';
export const FAINT = '#a1a1aa';
export const MUTED = '#5c5c63';
export const RED = '#d42a2a';
export const GOOD = '#5fcf95';
export const BAD = '#ff7b72';
export const LAST = '#cfdcff';
const SEATS = ['#7aa2ff', '#ff9a62', '#5fcf95', '#c3a6ff', '#ff9ec4', '#6fd3e0'];
export const seatColor = (n: number) => SEATS[Math.abs(n) % 6];
const PALETTE: Record<MiniColor, string> = {
  red: '#f2766b',
  orange: '#f7a64a',
  yellow: '#f6dc5a',
  green: '#6fcf8e',
  teal: '#5cc8c8',
  blue: '#6aa8f2',
  purple: '#b48cf0',
  pink: '#f49ac8',
  brown: '#c39a72',
  gray: '#b8b8c0',
};

const mixed = new Map<string, string>();
/** `share` of `a` over `b`. */
export function mix(a: string, b: string, share: number): string {
  const key = a + b + share;
  let out = mixed.get(key);
  if (out) return out;
  const x = Number.parseInt(a.slice(1), 16);
  const y = Number.parseInt(b.slice(1), 16);
  out = '#';
  for (const s of [16, 8, 0]) {
    const v = Math.round(((x >> s) & 255) * share + ((y >> s) & 255) * (1 - share));
    out += v.toString(16).padStart(2, '0');
  }
  if (mixed.size > 500) mixed.clear();
  mixed.set(key, out);
  return out;
}

export const accentOf = (a: Accent = 'stone') => ACCENTS[a][0];

/** The full color of a tone. */
export function toneColor(t: MiniTone | undefined, accent?: Accent): string {
  if (typeof t === 'number') return seatColor(t);
  if (isColor(t)) return PALETTE[t];
  switch (t) {
    case 'dark':
      return INK;
    case 'hold':
      return HOLD;
    case 'accent':
      return accentOf(accent ?? 'sky');
    case 'good':
      return GOOD;
    case 'bad':
      return BAD;
    case 'quiet':
      return SOFT;
    default:
      return PAPER;
  }
}
/** The color a drawing is filled with. */
export const artColor = (t: ArtTone, accent?: Accent) => (isHex(t) ? t : toneColor(t, accent));
/** A paler shade for grounds. Named colors keep their strength. */
export const tintColor = (t: MiniTone, accent?: Accent) =>
  isColor(t) || t === 'dark' || t === 'light' || t === 'quiet' || t === 'hold'
    ? toneColor(t, accent)
    : mix(toneColor(t, accent ?? 'stone'), PAPER, t === 'accent' ? 0.7 : 0.5);
export const inkOn = (fill: string) => (fill === INK ? PAPER : INK);

// Text

// Advance widths of ASCII 32 to 126 in the two faces the server draws with.
const WIDTHS = {
  display: [
    217, 282, 353, 620, 615, 967, 729, 177, 314, 312, 446, 512, 196, 337, 239, 356, 637, 332, 583,
    590, 619, 592, 631, 505, 637, 633, 247, 227, 512, 512, 512, 412, 967, 683, 653, 661, 668, 590,
    561, 693, 688, 273, 354, 661, 488, 893, 744, 698, 622, 697, 653, 625, 550, 687, 657, 960, 669,
    626, 563, 312, 354, 311, 557, 544, 283, 569, 614, 555, 614, 564, 390, 581, 604, 259, 265, 572,
    258, 913, 604, 592, 613, 613, 421, 533, 386, 597, 557, 840, 561, 577, 509, 337, 249, 336, 512,
  ],
  body: [
    238, 294, 347, 859, 597, 871, 771, 189, 398, 398, 506, 575, 230, 571, 239, 421, 710, 344, 571,
    596, 641, 620, 633, 534, 629, 633, 241, 265, 575, 575, 575, 527, 1047, 701, 630, 737, 711, 578,
    550, 772, 705, 263, 531, 639, 551, 883, 720, 791, 606, 791, 622, 597, 590, 680, 699, 1009, 658,
    625, 565, 359, 421, 359, 665, 725, 225, 576, 651, 599, 652, 597, 359, 589, 607, 267, 268, 567,
    258, 936, 607, 606, 651, 652, 395, 524, 420, 607, 553, 802, 561, 596, 478, 462, 263, 462, 575,
  ],
};
export type Font = 'display' | 'body';

export function measure(s: string, size: number, f: Font = 'display'): number {
  let w = 0;
  const t = WIDTHS[f];
  for (let i = 0; i < s.length; i++) w += t[s.charCodeAt(i) - 32] ?? 600;
  return (w * size) / 1000;
}

export function fit(s: string, width: number, size: number, least: number, f?: Font) {
  const w = measure(s, size, f);
  return w <= width ? size : Math.max(least, (size * width) / w);
}

/** Breaks text into at most `most` lines. The last may run long and is cut when drawn. */
export function wrap(s: string, width: number, size: number, most: number, f?: Font): string[] {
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
  return lines;
}

/**
 * Text on one line, or on two balanced lines when that reads larger. Null
 * when it fits neither way at `least` or above.
 */
export function twoLines(
  s: string,
  width: number,
  size: number,
  least: number,
  most = size,
  f?: Font,
): { lines: string[]; size: number } | null {
  const one = measure(s, size, f);
  if (one <= width) return { lines: [s], size };
  const single = (size * width) / one;
  if (single >= Math.max(least, size - 1)) return { lines: [s], size: single };
  let best: { lines: string[]; size: number } | null = null;
  let top = 0;
  for (let k = s.indexOf(' '); k > 0; k = s.indexOf(' ', k + 1)) {
    const lines = [s.slice(0, k), s.slice(k + 1)];
    const wide = Math.max(...lines.map((l) => measure(l, most, f)));
    const got = Math.min(most, (most * width) / wide);
    // Breaks between sentences read best, then even lines.
    const rank =
      (most * width) / wide + (/[.!?]/.test(s[k - 1]) ? 4 : /[,:;]/.test(s[k - 1]) ? 2 : 0);
    if (got >= least && rank > top) [best, top] = [{ lines, size: got }, rank];
  }
  if (best && best.size > single) return best;
  return single >= least ? { lines: [s], size: single } : null;
}

// Shapes

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export const inset = (r: Rect, d: number): Rect => ({
  x: r.x + d,
  y: r.y + d,
  w: r.w - 2 * d,
  h: r.h - 2 * d,
});
export const centered = (r: Rect, w: number, h: number): Rect => ({
  x: r.x + (r.w - w) / 2,
  y: r.y + (r.h - h) / 2,
  w,
  h,
});

const SUIT_MARK = { S: 'spade', H: 'heart', C: 'club', D: 'diamond' } as const;

/** How a mark names a picture from the game's `art/` folder, and one of the figures. */
export const ART_IMAGE = 'art:';
export const FIGURE_IMAGE = 'figure:';
/** Every figure, and every animal in each mood, as an SVG whose body is `currentColor`. */
export const figureSvgs = (): [string, string][] => [
  ...(Object.keys(FIGURES) as LayeredFigure[]).map((n): [string, string] => [n, figureSvg(n)]),
  ...animalArts().map((a): [string, string] => [a, animalSvg(...animalOf(a)!)]),
];
/** The color a figure or animal of the kit has of its own. */
function naturalOf(name: string): string | undefined {
  if (isFigure(name)) {
    const usual = NATURAL[name];
    return usual && FIGURE_PAINTS[usual];
  }
  const animal = animalOf(name);
  return animal && animalHex(ANIMALS[animal[0]].body);
}

/** Collects marks. */
export class Pen {
  readonly marks: SceneMark[] = [];
  /** Whether small print on cards grows with large cards. */
  scaled = false;
  constructor(
    readonly art: Record<string, PieceArt> = {},
    readonly accent?: Accent,
    readonly files: readonly string[] = [],
    readonly usual: Record<string, string> = {},
  ) {}

  box(r: Rect, fill: string | undefined, round = 0, line?: string, width = 0) {
    if (r.w <= 0 || r.h <= 0) return;
    this.marks.push({
      fill,
      line,
      width: line ? width : 0,
      paths: [],
      box: [r.x, r.y, r.w, r.h, Math.max(0, Math.min(round, r.w / 2, r.h / 2))],
    });
  }
  /** A box with an ink outline and a hard shadow. */
  raised(r: Rect, fill: string, round: number, width = 2, drop = 2, line = INK) {
    if (drop) this.box({ ...r, y: r.y + drop }, line, round);
    this.box(r, fill, round, line, width);
  }
  disc(x: number, y: number, r: number, fill: string | undefined, line?: string, width = 0) {
    if (r <= 0) return;
    this.marks.push({ fill, line, width: line ? width : 0, paths: [], disc: [x, y, r] });
  }
  poly(p: number[], fill: string | undefined, line?: string, width = 0) {
    this.marks.push({ fill, line, width: line ? width : 0, paths: [[...p, p[0], p[1]]] });
  }
  stroke(p: number[], line: string, width: number) {
    this.marks.push({ line, width, paths: [p] });
  }
  image(name: string, r: Rect, round: boolean) {
    this.marks.push(
      round
        ? { image: name, width: 0, paths: [], disc: [r.x + r.w / 2, r.y + r.h / 2, r.w / 2] }
        : { image: name, width: 0, paths: [], box: [r.x, r.y, r.w, r.h, r.w * 0.22] },
    );
  }
  text(
    text: string,
    x: number,
    y: number,
    size: number,
    o: {
      fill?: string;
      face?: Font;
      align?: 'left' | 'center' | 'right';
      width?: number;
      least?: number;
    } = {},
  ) {
    if (!text) return;
    const face = o.face ?? 'display';
    const s = o.width ? fit(text, o.width, size, o.least ?? Math.min(size, 10), face) : size;
    this.marks.push({
      fill: o.fill ?? INK,
      width: 0,
      paths: [],
      text: { text, x, y, size: s, face, align: o.align ?? 'center', width: o.width },
    });
  }

  /** A shared mark `size` across. */
  mark(m: MiniMark, x: number, y: number, size: number, fill = INK) {
    const r = size / 2;
    const P = (pts: number[]) => pts.map((v, i) => (i % 2 ? y : x) + v * r);
    const w = Math.max(1.5, size * 0.16);
    const line = (pts: number[]) => this.stroke(P(pts), fill, w);
    const poly = (pts: number[]) => this.poly(P(pts), fill);
    const dot = (a: number, b: number, k: number) => this.disc(x + a * r, y + b * r, k * r, fill);
    const stem = () => poly([0, 0.1, 0.38, 1, -0.38, 1]);
    switch (m) {
      case 'heart':
        dot(-0.46, -0.32, 0.52);
        dot(0.46, -0.32, 0.52);
        poly([-0.95, -0.15, 0, -0.3, 0.95, -0.15, 0, 0.95]);
        return;
      case 'spade':
        dot(-0.46, 0.15, 0.5);
        dot(0.46, 0.15, 0.5);
        poly([-0.92, -0.05, 0, -1, 0.92, -0.05, 0, 0.4]);
        stem();
        return;
      case 'club':
        dot(0, -0.5, 0.46);
        dot(-0.52, 0.15, 0.46);
        dot(0.52, 0.15, 0.46);
        dot(0, 0, 0.35);
        stem();
        return;
      case 'diamond':
        return poly([0, -1, 0.75, 0, 0, 1, -0.75, 0]);
      case 'star':
        return poly(star(0.45, 5));
      case 'flower':
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4;
          line([Math.cos(a) * 0.45, Math.sin(a) * 0.45, Math.cos(a) * 0.85, Math.sin(a) * 0.85]);
        }
        return dot(0, 0, 0.25);
      case 'crown':
        return poly([
          -0.85, 0.7, -1, -0.55, -0.45, -0.05, 0, -0.8, 0.45, -0.05, 1, -0.55, 0.85, 0.7,
        ]);
      case 'flag':
        line([-0.6, -0.9, -0.6, 0.9]);
        return poly([-0.6, -0.95, 0.9, -0.4, -0.6, 0.15]);
      case 'check':
        return line([-0.8, 0.05, -0.25, 0.6, 0.8, -0.6]);
      case 'cross':
        line([-0.7, -0.7, 0.7, 0.7]);
        return line([0.7, -0.7, -0.7, 0.7]);
      case 'dot':
        return dot(0, 0, 0.6);
      case 'ring':
        return this.disc(x, y, r * 0.9, undefined, fill, w);
      case 'up':
        return line([-0.7, 0.35, 0, -0.35, 0.7, 0.35]);
      case 'down':
        return line([-0.7, -0.35, 0, 0.35, 0.7, -0.35]);
      case 'left':
        return line([0.35, -0.7, -0.35, 0, 0.35, 0.7]);
      case 'right':
        return line([-0.35, -0.7, 0.35, 0, -0.35, 0.7]);
      case 'plus':
        line([0, -0.8, 0, 0.8]);
        return line([-0.8, 0, 0.8, 0]);
      case 'minus':
        return line([-0.8, 0, 0.8, 0]);
      case 'lock':
        line([-0.45, 0, -0.45, -0.5, -0.2, -0.85, 0.2, -0.85, 0.45, -0.5, 0.45, 0]);
        return this.box({ x: x - r * 0.8, y: y - r * 0.1, w: r * 1.6, h: r * 1.05 }, fill, r * 0.2);
      case 'coin':
        this.disc(x, y, r, HOLD, INK, Math.max(1.2, size * 0.1));
        return this.disc(x, y, r * 0.5, undefined, mix(INK, HOLD, 0.5), Math.max(1, size * 0.08));
    }
  }

  /** The mark that tells seats apart without color. */
  emblem(n: number, x: number, y: number, r: number, fill = INK) {
    const P = (pts: number[]) => pts.map((v, i) => (i % 2 ? y : x) + v * r);
    switch (n % 6) {
      case 0:
        return this.disc(x, y, r * 0.85, fill);
      case 1:
        return this.poly(P([0, -1, 1, 0.85, -1, 0.85]), fill);
      case 2:
        return this.box({ x: x - r * 0.8, y: y - r * 0.8, w: r * 1.6, h: r * 1.6 }, fill);
      case 3:
        return this.poly(P([0, -1.1, 1.1, 0, 0, 1.1, -1.1, 0]), fill);
      case 4:
        this.box({ x: x - r * 0.3, y: y - r, w: r * 0.6, h: r * 2 }, fill);
        return this.box({ x: x - r, y: y - r * 0.3, w: r * 2, h: r * 0.6 }, fill);
      default:
        return this.poly(P(star(0.5, 5)), fill);
    }
  }

  /**
   * Whether `name` is a picture from the game's `art/` folder, a figure, or an animal.
   */
  pictured(name: string | undefined) {
    return (
      !!name &&
      !Object.hasOwn(this.art, name) &&
      (this.files.includes(name) || isFigure(name) || !!animalOf(name))
    );
  }

  /** A short label in the lower right corner of a square `size` across. */
  badge(label: string, x: number, y: number, size: number) {
    const k = Math.max(7, size * 0.2);
    const bx = x + size * 0.3;
    const by = y + size * 0.3;
    this.disc(bx, by, k, INK, PAPER, 1.2);
    this.text(label, bx, by, k * 1.25, { fill: PAPER, width: k * 1.7, least: 6 });
  }

  /**
   * A drawing in a square `size` across: the game's own, filled with `fill`,
   * or a picture from its `art/` folder or a figure, filled with `tone`. Those
   * two sit on a light disc over a `dark` ground. False when there is none.
   */
  drawn(
    name: string | undefined,
    x: number,
    y: number,
    size: number,
    fill: string,
    { tone, dim, dark: night }: { tone?: ArtTone; dim?: boolean; dark?: boolean } = {},
  ) {
    if (!name) return false;
    if (!Object.hasOwn(this.art, name)) {
      const own = this.files.includes(name);
      if (!own && !isFigure(name) && !animalOf(name)) return false;
      if (size <= 0) return true;
      if (night) {
        this.disc(x, y, size * 0.56, PAPER);
        size *= 0.84;
      }
      const m: SceneMark = {
        image: (own ? ART_IMAGE : FIGURE_IMAGE) + name,
        width: 0,
        paths: [],
        box: [x - size / 2, y - size / 2, size, size, 0],
      };
      // A picture that keeps its own colors ignores `fill`.
      m.fill =
        tone !== undefined
          ? artColor(tone, this.accent)
          : own && Object.hasOwn(this.usual, name)
            ? this.usual[name]
            : (!own && naturalOf(name)) || accentOf(this.accent ?? 'sky');
      if (dim) m.alpha = 0.4;
      this.marks.push(m);
      return true;
    }
    const dark = fill === INK;
    const k = size / 100;
    for (const m of artMarks(this.art[name], {
      fill,
      ink: INK,
      detail: dark ? PAPER : INK,
      dark,
    }))
      this.marks.push({
        ...m,
        width: m.width * k,
        paths: m.paths.map((p) => p.map((v, i) => (i % 2 ? y : x) - size / 2 + v * k)),
      });
    return true;
  }

  /** A piece that fits a cell `size` across. A `flat` one lies centered, without a shadow. */
  piece(p: Piece, x: number, y: number, size: number, span = 1, flat = false) {
    const fill =
      p.seat !== undefined
        ? seatColor(p.seat)
        : p.tone === 'dark'
          ? INK
          : p.tone === 'hold'
            ? HOLD
            : isColor(p.tone)
              ? PALETTE[p.tone]
              : PAPER;
    const on = inkOn(fill);
    if (
      p.art &&
      this.drawn(p.art, x, y, size * 0.88, fill, { tone: p.artTone ?? p.seat ?? p.tone })
    ) {
      if (p.label && this.pictured(p.art)) this.badge(p.label, x, y, size);
      return;
    }
    if (p.mark) {
      if (p.seat !== undefined || p.tone === 'hold' || isColor(p.tone)) {
        // A colored mark with an ink edge.
        this.mark(p.mark, x, y, size * 0.72, INK);
        this.mark(p.mark, x, y, size * 0.52, fill);
      } else this.mark(p.mark, x, y, size * 0.6, p.tone === 'light' ? FAINT : INK);
      return;
    }
    const r = size * 0.4;
    const w = Math.max(1.2, size * 0.06);
    const drop = flat ? 0 : Math.max(1, size * 0.05);
    if (p.stones !== undefined) {
      const n = p.stones;
      const crowd = n / span;
      const s = size * (crowd > 12 ? 0.075 : crowd > 6 ? 0.095 : 0.12);
      for (let i = 0; i < n; i++) {
        const d = n === 1 ? 0 : size * 0.3 * Math.sqrt((i + 0.5) / n);
        const a = i * 2.39996;
        this.disc(
          x + Math.cos(a) * d,
          y + Math.sin(a) * d * (span * 1.3 - 0.3),
          s,
          fill,
          INK,
          Math.max(1, s * 0.28),
        );
      }
      return;
    }
    if (p.shape === 'cross' || p.shape === 'ring') {
      const t = size * 0.2;
      const k = r * 0.7;
      const draw = (c: string, width: number, dy: number) => {
        if (p.shape === 'ring') this.disc(x, y + dy, r * 0.78 + width / 2, undefined, c, width);
        else {
          this.stroke([x - k, y - k + dy, x + k, y + k + dy], c, width);
          this.stroke([x + k, y - k + dy, x - k, y + k + dy], c, width);
        }
      };
      draw(INK, t, drop);
      draw(INK, t, 0);
      draw(fill, t - w * 1.6, 0);
      return;
    }
    const cy = y - drop / 2;
    const body = (dy: number, edge: boolean) => {
      const line = edge ? INK : undefined;
      const c = edge ? fill : INK;
      if (p.shape === 'square')
        this.box(
          { x: x - r * 0.92, y: cy - r * 0.92 + dy, w: r * 1.84, h: r * 1.84 },
          c,
          r * 0.3,
          line,
          w,
        );
      else if (p.shape === 'diamond') {
        const k = r * 0.95;
        this.poly(
          [x, cy - k + dy, x + k, cy + dy, x, cy + k + dy, x - k, cy + dy],
          c,
          INK,
          w * 1.4,
        );
      } else this.disc(x, cy + dy, r, c, line, w);
    };
    if (drop) body(drop, false);
    body(0, true);
    if (p.label) this.text(p.label, x, cy, r * 1.15, { fill: on, width: r * 1.4, least: r * 0.5 });
    else if (p.crowned) this.mark('crown', x, cy, r * 1.05, on);
    else if (p.seat !== undefined && (p.shape ?? 'disc') === 'disc')
      this.emblem(p.seat, x, cy, r * 0.36, on);
  }

  /** Pips of a die face in a square. */
  pips(n: number, x: number, y: number, size: number, fill: string) {
    const at: Record<number, number[]> = {
      1: [4],
      2: [2, 6],
      3: [2, 4, 6],
      4: [0, 2, 6, 8],
      5: [0, 2, 4, 6, 8],
      6: [0, 2, 3, 5, 6, 8],
      7: [0, 2, 3, 4, 5, 6, 8],
      8: [0, 1, 2, 3, 5, 6, 7, 8],
      9: [0, 1, 2, 3, 4, 5, 6, 7, 8],
    };
    const d = size * 0.25;
    for (const i of at[n] ?? [])
      this.disc(x + ((i % 3) - 1) * d, y + (Math.floor(i / 3) - 1) * d, size * 0.09, fill);
  }

  /**
   * A card or tile. `seen` is how much of its width shows past the next card,
   * and `top` how much of its height.
   */
  card(
    f: Face,
    r: Rect,
    o: { dim?: boolean; on?: boolean; seen?: number; top?: number; flat?: boolean } = {},
  ) {
    const dim = o.dim ?? f.dim;
    const on = o.on ?? f.on;
    const side = Math.min(r.w, r.h);
    const round = Math.min(10, side * 0.16);
    const line = Math.max(1.5, Math.min(2.2, side * 0.045));
    const drop = o.flat ? 0 : 2.5;
    if (f.back) {
      const c =
        f.tone !== undefined ? toneColor(f.tone, this.accent) : accentOf(this.accent ?? 'sky');
      this.raised(r, on ? HOLD : c, round, line, drop && 2);
      this.box(inset(r, side * 0.14), mix(c, PAPER, 0.55), round * 0.5, INK, 1);
      return;
    }
    let fill = on ? HOLD : f.tone !== undefined ? tintColor(f.tone, this.accent) : PAPER;
    if (f.tone === 'dark' && !on) fill = INK;
    let ink = f.card && isRed(f.card) ? RED : inkOn(fill);
    if (dim) {
      fill = '#f6f6f8';
      ink = '#b4b4bb';
      this.box(r, fill, round, RULE, line);
    } else this.raised(r, fill, round, line, drop);
    const seen = Math.min(r.w, o.seen ?? r.w);
    const markInk =
      !f.card && !dim && f.tone === undefined && (f.mark === 'heart' || f.mark === 'diamond')
        ? RED
        : ink;
    const top = Math.min(r.h, o.top ?? r.h);
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    const grow = this.scaled ? Math.max(1, r.w / 52) : 1;
    const subInk = dim ? ink : fill === INK ? PAPER : isColor(f.tone) && !on ? INK : MUTED;
    const wide = !!f.card && !f.sub && r.w > r.h * 1.15 && seen >= r.w * 0.8;
    if ((top < r.h * 0.6 && !f.domino) || wide) {
      // Side by side on a wide card, or in the strip along the top that shows.
      const words = f.label ?? (f.card ? rankLabel(f.card) : '');
      const mark = f.card ? SUIT_MARK[suitOf(f.card)] : f.mark;
      const strip = top < r.h * 0.6;
      const y = r.y + top / 2 + (strip ? 0.5 : 0);
      const fs = Math.min(top * (strip ? 0.72 : 0.52), r.w * 0.4);
      const pictured = !f.card && this.pictured(f.art);
      const k = pictured
        ? Math.min(top * (strip ? 0.8 : 0.62), r.w * 0.4)
        : mark
          ? Math.min(top * (strip ? 0.62 : 0.4), r.w * 0.32)
          : 0;
      const room = r.w - 6 - (k ? k + 3 : 0);
      const tw = Math.min(room, measure(words, fs));
      const x0 = cx - (tw + (k ? k + (words ? 3 : 0) : 0)) / 2;
      this.text(words, x0 + tw / 2, y, fs, { fill: ink, width: room + 1, least: 7 });
      const mx = x0 + tw + (words ? 3 : 0) + k / 2;
      if (pictured)
        this.drawn(f.art, mx, y, k, PAPER, { tone: faceTone(f), dim, dark: fill === INK });
      else if (mark) this.mark(mark, mx, y, k, markInk);
      return;
    }
    if (f.card) {
      const rank = f.label ?? rankLabel(f.card);
      const suit = SUIT_MARK[suitOf(f.card)];
      const subH = f.sub ? Math.min(16 * grow, r.h * 0.26) : 0;
      const h = r.h - subH;
      if (seen < r.w * 0.8) {
        const k = Math.min(r.w, seen * 1.5);
        const x = r.x + Math.max(seen, k * 0.6) / 2 + 1;
        this.text(rank, x, r.y + r.h * 0.24, k * 0.42, { fill: ink, width: seen - 3, least: 8 });
        this.mark(suit, x, r.y + r.h * 0.56, Math.min(k * 0.36, seen - 6), ink);
      } else if (r.h < r.w * 1.2) {
        const fs = Math.min(r.w * 0.42, h * 0.42);
        this.text(rank, cx, r.y + h * 0.32, fs, { fill: ink, width: r.w - 6, least: 8 });
        this.mark(suit, cx, r.y + h * 0.7, Math.min(r.w * 0.36, h * 0.32), ink);
      } else if (subH) {
        this.text(rank, cx, r.y + h * 0.3, r.w * 0.4, { fill: ink, width: r.w - 6, least: 8 });
        this.mark(suit, cx, r.y + h * 0.72, Math.min(r.w * 0.4, h * 0.36), ink);
      } else {
        this.text(rank, r.x + r.w * 0.3, r.y + r.h * 0.22, r.w * 0.38, {
          fill: ink,
          width: r.w * 0.46,
          least: 8,
        });
        this.mark(suit, cx, r.y + r.h * 0.62, r.w * 0.46, ink);
      }
      if (f.sub && seen >= r.w * 0.8)
        this.text(f.sub, cx, r.y + r.h - subH / 2 - 3, 11 * grow, {
          fill: subInk,
          face: 'body',
          width: r.w - 6,
          least: 7,
        });
      return;
    }
    if (f.domino) {
      const [a, b] = dominoHalves(f.domino);
      const s = Math.min(r.w, r.h / 2);
      this.box({ x: r.x + r.w * 0.15, y: cy - 0.75, w: r.w * 0.7, h: 1.5 }, dim ? RULE : ink);
      this.pips(a, cx, cy - s / 2, s, ink);
      this.pips(b, cx, cy + s / 2, s, ink);
      return;
    }
    const x = seen < r.w * 0.8 ? r.x + seen / 2 + 1 : cx;
    const room = seen - 6;
    const icon = f.art || f.mark;
    const label = f.label ?? '';
    const big = label.length <= 3;
    const subH = f.sub ? Math.min(16 * grow, r.h * 0.24) : 0;
    const mid = cy - subH / 2;
    const drawIcon = (iy: number, s: number) => {
      if (
        !this.drawn(
          f.art,
          x,
          iy,
          s,
          dim ? RULE : f.tone !== undefined ? toneColor(f.tone, this.accent) : PAPER,
          {
            tone: faceTone(f),
            dim,
            dark: fill === INK,
          },
        )
      )
        if (f.mark) this.mark(f.mark, x, iy, s * 0.8, markInk);
    };
    const size = big ? Math.min(r.w * 0.5, r.h * 0.42) : Math.min(14 * grow, r.w * 0.26);
    if (icon && label) {
      const s = Math.min(room, (r.h - subH) * (big ? 0.36 : 0.5));
      if (big) {
        this.text(label, x, mid - s * 0.45, size * 0.85, { fill: ink, width: room, least: 8 });
        drawIcon(mid + s * 0.6, s);
      } else {
        drawIcon(mid - 8 * grow, s);
        this.text(label, x, r.y + r.h - subH - 12 * grow, size, {
          fill: ink,
          width: room,
          least: 8,
        });
      }
    } else if (icon) drawIcon(mid, Math.min(room, r.h - subH) * 0.75);
    else this.text(label, x, mid, size, { fill: ink, width: room, least: 8 });
    if (f.sub)
      this.text(f.sub, x, r.y + r.h - subH / 2 - 4, 11 * grow, {
        fill: subInk,
        face: 'body',
        width: r.w < 44 ? seen - 3 : room,
        least: r.w < 44 ? 7 : 8,
      });
  }

  /** An empty place for a card. */
  slot(r: Rect, lit = false) {
    this.box(
      r,
      lit ? mix(HOLD, PAPER, 0.5) : undefined,
      Math.min(10, r.w * 0.16),
      lit ? INK : '#c4c4cb',
      1.5,
    );
  }
}

/** The tone a card's picture takes. */
const faceTone = (f: Face) =>
  f.artTone ?? (typeof f.tone === 'number' || isColor(f.tone) ? f.tone : undefined);

function star(inner: number, n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n * 2; i++) {
    const a = (i * Math.PI) / n - Math.PI / 2;
    const k = i % 2 ? inner : 1.05;
    out.push(Math.cos(a) * k, Math.sin(a) * k + 0.05);
  }
  return out;
}
