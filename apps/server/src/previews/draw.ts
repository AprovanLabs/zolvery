// Draws a sketch in the house style: ink outlines, flat color, hard shadows.
import { PREVIEW_SIZE, type Sketch, type SketchCell, type SketchPiece } from 'zolvery/platform';
import {
  band,
  Canvas,
  circle,
  line,
  mix,
  outset,
  polygon,
  type Rgb,
  rect,
  rgb,
  type Shape,
  union,
} from './canvas';

const INK = rgb('#161616');
const PAPER = rgb('#ffffff');
const HOLD = rgb('#ffd84d');
const RULE = rgb('#dcdce0');
const SEATS = ['#7aa2ff', '#ff9a62', '#5fcf95', '#c3a6ff', '#ff9ec4', '#6fd3e0'].map(rgb);
const ACCENTS: Record<NonNullable<Sketch['accent']>, Rgb> = {
  sky: rgb('#7aa2ff'),
  leaf: rgb('#8fd694'),
  sand: rgb('#f5cf6b'),
  rose: rgb('#ff9ec4'),
  lilac: rgb('#c3a6ff'),
  sea: rgb('#6fd3e0'),
  clay: rgb('#ff9a62'),
  stone: rgb('#c9cfdc'),
};
const TONES = { light: PAPER, dark: INK, hold: HOLD };
const MOST = 20;

const seat = (n: number) => SEATS[Math.abs(Math.trunc(n)) % SEATS.length];

/** Whether a sketch can be drawn. */
export const drawable = (s: Sketch | null): s is Sketch =>
  !!s &&
  [s.rows, s.cols].every((n) => Number.isInteger(n) && n > 0 && n <= MOST) &&
  Array.isArray(s.cells) &&
  s.cells.length === s.rows * s.cols;

type Points = [number, number][];
const around = (cx: number, cy: number, r: number, pts: Points) =>
  polygon(pts.map(([x, y]) => [cx + x * r, cy + y * r] as const));
const DIAMOND: Points = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];
const CROWN: Points = [
  [-0.8, 0.6],
  [-0.95, -0.5],
  [-0.4, -0.05],
  [0, -0.7],
  [0.4, -0.05],
  [0.95, -0.5],
  [0.8, 0.6],
];

/** Each seat's own mark, in the order `Token` uses. */
function emblem(n: number, x: number, y: number, r: number): Shape {
  switch (Math.abs(Math.trunc(n)) % 6) {
    case 0:
      return circle(x, y, r * 0.85);
    case 1:
      return around(x, y, r, [
        [0, -1],
        [1, 0.85],
        [-1, 0.85],
      ]);
    case 2:
      return rect(x - r * 0.8, y - r * 0.8, r * 1.6, r * 1.6);
    case 3:
      return around(x, y, r * 1.1, DIAMOND);
    case 4:
      return union(
        rect(x - r * 0.3, y - r, r * 0.6, r * 2),
        rect(x - r, y - r * 0.3, r * 2, r * 0.6),
      );
    default:
      return polygon(
        Array.from({ length: 10 }, (_, i) => {
          const a = (i * Math.PI) / 5 - Math.PI / 2;
          const k = i % 2 ? r * 0.5 : r * 1.15;
          return [x + Math.cos(a) * k, y + Math.sin(a) * k] as const;
        }),
      );
  }
}

function piece(c: Canvas, p: SketchPiece, x: number, y: number, size: number, span: number) {
  const fill = p.seat !== undefined ? seat(p.seat) : TONES[p.tone ?? 'light'];
  const mark = p.seat === undefined && p.tone === 'dark' ? PAPER : INK;
  const r = size * 0.39;
  const w = Math.max(2, size * 0.06);
  const drop = Math.max(2, size * 0.06);

  if (p.stones !== undefined) {
    const n = Math.max(0, Math.min(24, Math.trunc(p.stones)));
    const crowd = n / span;
    const s = size * (crowd > 12 ? 0.075 : crowd > 6 ? 0.095 : 0.12);
    const spread = size * 0.3;
    for (let i = 0; i < n; i++) {
      // A sunflower spiral spreads any number evenly.
      const d = n === 1 ? 0 : spread * Math.sqrt((i + 0.5) / n);
      const a = i * 2.39996;
      c.inked(
        circle(x + Math.cos(a) * d, y + Math.sin(a) * d * (span * 1.3 - 0.3), s),
        fill,
        INK,
        Math.max(1.5, s * 0.28),
      );
    }
    return;
  }
  if (p.shape === 'cross' || p.shape === 'ring') {
    const k = r * 0.72;
    const t = size * 0.2;
    const s =
      p.shape === 'ring'
        ? band(circle(x, y, r * 0.78), t)
        : union(line(x - k, y - k, x + k, y + k, t), line(x + k, y - k, x - k, y + k, t));
    c.inked(s, fill, INK, w * 0.8, drop);
    return;
  }
  const cy = y - drop / 2;
  const s =
    p.shape === 'square'
      ? rect(x - r * 0.92, cy - r * 0.92, r * 1.84, r * 1.84, r * 0.3)
      : p.shape === 'diamond'
        ? outset(around(x, cy, r * 0.95, DIAMOND), r * 0.12)
        : circle(x, cy, r);
  c.inked(s, fill, INK, w, drop);
  if (p.crowned) c.fill(around(x, cy, r * 0.55, CROWN), mark);
  else if (p.seat !== undefined && (p.shape ?? 'disc') === 'disc')
    c.fill(emblem(p.seat, x, cy, r * 0.36), mark);
}

const spanOf = (cell: SketchCell | null) => Math.max(1, Math.min(4, cell?.span ?? 1));

/** A PNG of the sketch, centered with room to spare for messengers that crop. */
export function drawSketch(s: Sketch): Buffer {
  const { width, height } = PREVIEW_SIZE;
  const accent = ACCENTS[s.accent ?? 'sky'] ?? ACCENTS.sky;
  const look = s.look ?? 'tiles';
  const c = new Canvas(width, height, mix(accent, PAPER, 0.45));
  const gap = look === 'tiles' ? 0.08 : 0;
  const pad = 0.22;
  const size = Math.min(
    150,
    (height - 110) / (s.rows + pad * 2),
    (width - 260) / (s.cols + pad * 2),
  );
  const bw = (s.cols + pad * 2) * size;
  const bh = (s.rows + pad * 2) * size;
  const left = (width - bw) / 2;
  const top = (height - bh) / 2 - 5;
  const edge = Math.max(4, Math.min(7, size * 0.08));
  const surface = look === 'holes' ? mix(accent, PAPER, 0.8) : mix(accent, PAPER, 0.2);
  c.inked(rect(left, top, bw, bh, Math.min(32, size * 0.35)), surface, INK, edge, 10);

  const ox = left + pad * size;
  const oy = top + pad * size;
  const ruled = look === 'framed' || look === 'checkered';
  if (ruled) c.fill(rect(ox - 3, oy - 3, s.cols * size + 6, s.rows * size + 6, 8), INK);

  s.cells.forEach((cell, i) => {
    if (cell?.off) return;
    const row = Math.floor(i / s.cols);
    const col = i % s.cols;
    const x = ox + col * size;
    const y = oy + row * size;
    const dark = look === 'checkered' && (s.rows - 1 - row + col) % 2 === 0;
    let fill = dark ? mix(accent, INK, 0.85) : PAPER;
    if (cell?.tint !== undefined)
      fill = cell.tint === 'accent' ? mix(accent, PAPER, 0.75) : mix(seat(cell.tint), PAPER, 0.45);
    if (cell?.last) fill = mix(HOLD, PAPER, 0.7);
    if (cell?.won) fill = HOLD;
    const g = (gap * size) / 2;
    if (look === 'holes') {
      const m = size * 0.06;
      const tall = size * spanOf(cell);
      c.inked(
        rect(x + m, y + m, size - 2 * m, tall - 2 * m, size),
        fill,
        INK,
        Math.max(2, size * 0.035),
      );
    } else if (ruled) {
      const k = look === 'framed' ? 1.25 : 0;
      c.fill(rect(x + k, y + k, size - 2 * k, size - 2 * k), fill);
    } else {
      const tile = rect(x + g, y + g, size - 2 * g, size - 2 * g, size * 0.14);
      c.inked(
        tile,
        fill,
        cell?.last || cell?.won ? INK : mix(INK, RULE, 0.75),
        Math.max(2, size * 0.035),
      );
    }
  });
  s.cells.forEach((cell, i) => {
    if (!cell?.piece || cell.off) return;
    piece(
      c,
      cell.piece,
      ox + ((i % s.cols) + 0.5) * size,
      oy + (Math.floor(i / s.cols) + spanOf(cell) / 2) * size,
      size,
      spanOf(cell),
    );
  });
  return c.png();
}
