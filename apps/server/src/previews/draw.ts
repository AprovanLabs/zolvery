// Draws a table's summary in the house style: ink outlines, flat color, hard shadows.
import {
  initial,
  type MatchSummary,
  ordinal,
  PREVIEW_SIZE,
  type Sketch,
  type SketchCell,
  type SketchPiece,
  TOP_PLACES,
} from 'zolvery/platform';
import { resizeSquare } from '../core/png';
import { PIXELS_SIDE } from '../pictures/service';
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
import type { EntrySummary } from './entry';
import { ICON_SIDE } from './files';
import { field, type PlaceSummary, result } from './place';
import { drawScene } from './scene';
import { aside, score, scored, verdict, whose } from './summary';
import { capHeight, cut, drawableText, type Face, fit, measure, text, wrap } from './text';

const INK = rgb('#161616');
const PAPER = rgb('#ffffff');
const HOLD = rgb('#ffd84d');
const RULE = rgb('#dcdce0');
const SOFT = rgb('#eeeef1');
const FAINT = rgb('#a1a1aa');
const SEATS = ['#7aa2ff', '#ff9a62', '#5fcf95', '#c3a6ff', '#ff9ec4', '#6fd3e0'].map(rgb);
const ACCENTS: Record<NonNullable<Sketch['accent']>, Rgb> = {
  sky: rgb('#7aa2ff'),
  leaf: rgb('#8fd694'),
  sand: rgb('#f5cf6b'),
  rose: rgb('#ff9ec4'),
  lilac: rgb('#c3a6ff'),
  sea: rgb('#6fd3e0'),
  clay: rgb('#ff9a62'),
  stone: rgb('#c8c8ce'),
};
const TONES = { light: PAPER, dark: INK, hold: HOLD };

const seat = (n: number) => SEATS[Math.abs(Math.trunc(n)) % SEATS.length];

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
  const label = p.label && drawableText(p.label);
  if (label) {
    const big = fit(label, r * 1.35, r * 1.15, r * 0.5);
    text(c, label, x, cy + capHeight(big) / 2, { size: big, color: mark, align: 'center' });
  } else if (p.crowned) c.fill(around(x, cy, r * 0.55, CROWN), mark);
  else if (p.seat !== undefined && (p.shape ?? 'disc') === 'disc')
    c.fill(emblem(p.seat, x, cy, r * 0.36), mark);
}

const spanOf = (cell: SketchCell | null) => Math.max(1, Math.min(4, cell?.span ?? 1));

type Box = { x: number; y: number; w: number; h: number };

/** Draws a sketch centered in a box. */
function board(c: Canvas, s: Sketch, box: Box) {
  const accent = ACCENTS[s.accent ?? 'stone'] ?? ACCENTS.stone;
  const look = s.look ?? 'tiles';
  const gap = look === 'tiles' ? 0.08 : 0;
  const pad = 0.22;
  const size = Math.min(150, box.h / (s.rows + pad * 2), box.w / (s.cols + pad * 2));
  const bw = (s.cols + pad * 2) * size;
  const bh = (s.rows + pad * 2) * size;
  const left = box.x + (box.w - bw) / 2;
  const top = box.y + (box.h - bh) / 2;
  const edge = Math.max(4, Math.min(7, size * 0.08));
  const surface = look === 'holes' ? RULE : SOFT;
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
}

const { width: W, height: H } = PREVIEW_SIZE;
const M = 52;
const MUTED = rgb('#55555c');

type Player = MatchSummary['players'][number] & { seat: number };

/** Names these fonts can draw, with stand-ins for the rest. */
function legible(s: MatchSummary): MatchSummary {
  const players = s.players.map((p, i) => ({
    ...p,
    name: drawableText(p.name) || `Player ${i + 1}`,
  }));
  const hostAt = s.players.findIndex((p) => p.name === s.host);
  const host = drawableText(s.host) || (hostAt >= 0 ? players[hostAt].name : 'A friend');
  const clean = (v?: string) => (v && drawableText(v)) || undefined;
  return {
    ...s,
    game: drawableText(s.game) || 'Zolvery',
    host,
    players,
    unit: clean(s.unit),
    note: clean(s.note),
    result: s.result && { ...s.result, label: clean(s.result.label) },
  };
}

/** Text centered vertically on `y`. */
function mid(
  c: Canvas,
  s: string,
  x: number,
  y: number,
  size: number,
  o: {
    color?: Rgb;
    face?: Face;
    align?: 'left' | 'center' | 'right';
    width?: number;
    least?: number;
  } = {},
) {
  const face = o.face ?? 'display';
  const at = o.width === undefined ? size : fit(s, o.width, size, o.least ?? size * 0.7, face);
  return text(c, s, x, y + capHeight(at, face) / 2, { color: INK, ...o, size: at, face });
}

function token(c: Canvas, p: Player, x: number, y: number, r: number) {
  const w = Math.max(3, r * 0.13);
  if (p.open) {
    c.inked(circle(x, y, r), PAPER, INK, w);
    mid(c, '?', x, y, r * 1.2, { align: 'center' });
    return;
  }
  c.inked(circle(x, y, r), seat(p.seat), INK, w, r * 0.1);
  c.fill(emblem(p.seat, x, y, r * 0.4), INK);
}

const scaled = (px: Uint8Array, from: number, to: number) =>
  resizeSquare(Buffer.from(px.buffer, px.byteOffset, px.byteLength), from, to);

/**
 * A player as the app's `Avatar` shows them: their profile picture, `PIXELS_SIDE`
 * pixels square, or their initial. `ring` is the color around the picture and
 * behind the initial.
 */
function avatar(
  c: Canvas,
  { name, face }: { name: string; face: Uint8Array | null },
  x: number,
  y: number,
  r: number,
  ring: Rgb = SOFT,
) {
  const w = Math.max(3, r * 0.07);
  c.inked(circle(x, y, r), ring, INK, w, Math.max(3, r * 0.1));
  if (face) {
    const inner = Math.floor(r - w * 1.6 - r * 0.12);
    c.fill(circle(x, y, inner + w * 0.6), INK);
    c.paste(
      scaled(face, PIXELS_SIDE, inner * 2),
      inner * 2,
      x - inner,
      y - inner,
      circle(x, y, inner),
    );
    return;
  }
  const letter = drawableText(initial(name)) || drawableText(initial(drawableText(name) ?? ''));
  if (letter && letter !== '?') {
    mid(c, letter, x, y, r, { align: 'center', width: r * 1.3 });
    return;
  }
  // A plain figure for names these fonts can't draw.
  c.fill(circle(x, y - r * 0.22, r * 0.24), INK);
  c.fill(rect(x - r * 0.42, y + r * 0.12, r * 0.84, r * 0.36, r * 0.18), INK);
}

function crown(c: Canvas, x: number, y: number, r: number) {
  c.inked(outset(around(x, y, r, CROWN), r * 0.16), HOLD, INK, Math.max(3, r * 0.14), r * 0.12);
}

/** What is happening now, in a few words. */
function status(s: MatchSummary) {
  if (s.phase === 'over') return verdict(s);
  if (s.phase === 'invite') return `${s.host} invited you`;
  if (s.phase === 'ended') return 'Game ended';
  return whose(s) ?? 'In play';
}

/** A rounded label. Returns its width. */
function pill(
  c: Canvas,
  s: MatchSummary,
  x: number,
  y: number,
  most: number,
  align: 'left' | 'center' = 'left',
  h = 68,
) {
  const words = status(s);
  const over = s.phase === 'over';
  const crowned = over && s.players.some((p) => p.won);
  const up = s.players.flatMap((p, i) => (p.turn ? [i] : []));
  const fill = crowned
    ? HOLD
    : over
      ? PAPER
      : s.phase === 'playing' && up.length === 1
        ? seat(up[0])
        : INK;
  return label(c, words, fill, crowned, x, y, most, align, h);
}

function label(
  c: Canvas,
  words: string,
  fill: Rgb,
  crowned: boolean,
  x: number,
  y: number,
  most: number,
  align: 'left' | 'center',
  h: number,
) {
  const ink = fill === INK ? PAPER : INK;
  const lead = crowned ? h * 0.62 : 0;
  const padX = h * 0.42;
  const room = most - padX * 2 - lead;
  const size = fit(words, room, h * 0.52, h * 0.36);
  const w = Math.min(most, measure(words, size) + padX * 2 + lead);
  const left = align === 'center' ? x - w / 2 : x;
  c.inked(rect(left, y - h / 2, w, h, h / 2), fill, INK, 5, 6);
  if (crowned) c.fill(around(left + padX + h * 0.2, y - 1, h * 0.27, CROWN), INK);
  mid(c, words, left + padX + lead, y, size, { color: ink, width: room + 1, least: size });
  return w;
}

const lit = (p: Player) => !!(p.turn || p.won);
const cardFill = (p: Player) =>
  p.won ? mix(HOLD, PAPER, 0.55) : p.turn && !p.open ? mix(seat(p.seat), PAPER, 0.3) : PAPER;

/** One player on a line: mark, name, and score. */
function row(c: Canvas, p: Player, { x, y, w, h }: Box, unit?: string) {
  const on = lit(p);
  c.inked(rect(x, y, w, h, Math.min(26, h * 0.3)), cardFill(p), INK, on ? 5 : 4, on ? 8 : 4);
  const cy = y + h / 2;
  const r = Math.min(h * 0.32, 40);
  const inset = Math.max(14, h * 0.2);
  token(c, p, x + inset + r, cy, r);
  let right = x + w - inset - 4;
  if (p.score !== undefined) {
    const big = Math.min(h * (unit ? 0.52 : 0.62), 92);
    const sw = mid(c, score(p.score), right, unit ? cy - h * 0.1 : cy, big, {
      align: 'right',
      width: w * 0.36,
    });
    const uw = unit
      ? mid(c, unit, right, cy + h * 0.3, Math.min(26, h * 0.2), {
          align: 'right',
          face: 'body',
          color: MUTED,
          width: w * 0.36,
        })
      : 0;
    right -= Math.max(sw, uw) + 18;
  } else if (p.won) {
    crown(c, right - r * 0.8, cy, r * 0.75);
    right -= r * 1.8 + 10;
  } else if (p.turn && !p.open) {
    const k = r * 0.5;
    const tx = right - k;
    c.fill(
      outset(
        around(tx, cy, k, [
          [-0.5, -0.9],
          [0.8, 0],
          [-0.5, 0.9],
        ]),
        3,
      ),
      INK,
    );
    right -= r * 1.4 + 10;
  }
  const left = x + inset + r * 2 + Math.max(12, h * 0.16);
  const tag = h >= 100 && p.score !== undefined && on ? (p.won ? 'Winner' : 'Up now') : null;
  const size = Math.min(h * (tag ? 0.38 : 0.48), 50);
  if (tag) {
    mid(c, p.name, left, cy - h * 0.1, size, { width: right - left });
    mid(c, tag, left, cy + h * 0.27, Math.min(26, h * 0.2), {
      face: 'body',
      color: MUTED,
      width: right - left,
    });
  } else mid(c, p.name, left, cy, size, { width: right - left });
}

/** Players in one or two columns inside a box. */
function rows(c: Canvas, s: MatchSummary, all: Player[], box: Box, tallest = 150) {
  const cols = all.length > 6 || (all.length > 3 && box.w > 800) ? 2 : 1;
  const shown = all.slice(0, 12);
  const n = Math.ceil(shown.length / cols);
  const gap = n > 4 ? 10 : n > 2 ? 12 : 22;
  const h = Math.min(tallest, (box.h - gap * (n - 1)) / n);
  const w = (box.w - 20 * (cols - 1)) / cols;
  const top = box.y + (box.h - (h * n + gap * (n - 1))) / 2;
  shown.forEach((p, i) => {
    row(
      c,
      p,
      { x: box.x + (i % cols) * (w + 20), y: top + Math.floor(i / cols) * (h + gap), w, h },
      h >= 120 ? s.unit : undefined,
    );
  });
}

/** The line under the players. */
function footnote(s: MatchSummary, unitShown: boolean) {
  const unit = !unitShown && scored(s) && s.unit && s.unit !== 'points' ? s.unit : null;
  const said = unit && unit[0].toUpperCase() + unit.slice(1);
  return [aside(s), said].filter(Boolean).join(' · ');
}

function withBoard(c: Canvas, s: MatchSummary, all: Player[], b: Sketch) {
  const side = 540;
  const x = M + side + 48;
  const w = W - x - M;
  board(c, b, { x: M - 8, y: 36, w: side, h: H - 84 });

  const title = fit(s.game, w, 64, 44);
  const lines = wrap(s.game, w, title, all.length > 3 ? 1 : 2);
  let y = 50;
  for (const l of lines) {
    text(c, l, x, y + capHeight(title), { size: title, color: INK });
    y += title * 1.08;
  }
  const tall = all.length <= 2;
  y += 6;
  pill(c, s, x, y + 34, w);
  y += 68 + (tall ? 34 : 26);

  const foot = footnote(s, tall);
  const bottom = H - 48 - (foot ? 52 : 0);
  rows(c, s, all, { x, y, w, h: bottom - y });
  if (foot) mid(c, foot, x + 4, H - 66, 32, { face: 'body', width: w });
}

function withWideBoard(c: Canvas, s: MatchSummary, all: Player[], b: Sketch) {
  const n = Math.min(all.length, 4);
  const foot = footnote(s, n <= 2);
  const pw = pill(c, s, -W, -200, 560, 'left', 64);
  pill(c, s, W - M - pw, 70, 560, 'left', 64);
  const room = W - M * 2 - pw - 30;
  if (foot) {
    mid(c, s.game, M, 52, 54, { width: room });
    mid(c, foot, M + 2, 102, 28, { face: 'body', width: room });
  } else mid(c, s.game, M, 70, 60, { width: room });
  board(c, b, { x: M, y: 134, w: W - M * 2, h: 322 });
  const gap = 24;
  const w = (W - M * 2 - gap * (n - 1)) / n;
  all.slice(0, n).forEach((p, i) => {
    row(c, p, { x: M + i * (w + gap), y: 480, w, h: 112 }, n <= 2 ? s.unit : undefined);
  });
}

function header(c: Canvas, s: MatchSummary, foot: string) {
  mid(c, s.game, W / 2, 76, 64, { align: 'center', width: W - M * 4 });
  pill(c, s, W / 2, 160, W - M * 4, 'center');
  if (foot) mid(c, foot, W / 2, H - 50, 32, { align: 'center', face: 'body', width: W - M * 4 });
}

/** Two players face to face, with their scores large. */
function faceOff(c: Canvas, s: MatchSummary, all: Player[]) {
  const foot = aside(s) ?? '';
  header(c, s, foot);
  const gap = 110;
  const w = (W - M * 2 - 60 - gap) / 2;
  const top = 226;
  const h = (foot ? H - 96 : H - 52) - top;
  all.forEach((p, i) => {
    const x = M + 30 + i * (w + gap);
    const cx = x + w / 2;
    const on = lit(p);
    c.inked(rect(x, top, w, h, 34), cardFill(p), INK, 6, on ? 12 : 6);
    const body = top + 100 + (h - 120) / 2;
    if (p.score !== undefined) {
      const r = 26;
      const size = fit(p.name, w - 140, 46, 32);
      const nw = Math.min(measure(p.name, size), w - 140);
      const start = cx - (nw + r * 2 + 16) / 2;
      const ny = top + 58;
      token(c, p, start + r, ny, r);
      mid(c, p.name, start + r * 2 + 16, ny, size, { width: w - 139, least: size });
      const big = Math.min(150, (h - 120) * (s.unit ? 1.05 : 1.2));
      mid(c, score(p.score), cx, s.unit ? body - 16 : body, big, {
        align: 'center',
        width: w - 70,
        least: 60,
      });
      if (s.unit)
        mid(c, s.unit, cx, top + h - 36, 30, { align: 'center', face: 'body', color: MUTED });
    } else {
      const at = top + (h - 90) / 2 + 8;
      if (p.won) crown(c, cx, at, 64);
      else token(c, p, cx, at, 62);
      mid(c, p.name, cx, top + h - 62, 54, { align: 'center', width: w - 60, least: 34 });
    }
    if (p.won && p.score !== undefined) crown(c, x + w - 22, top + 6, 34);
  });
  mid(c, s.coop ? '&' : 'vs', W / 2, top + h / 2, 48, { align: 'center' });
}

function standings(c: Canvas, s: MatchSummary, all: Player[]) {
  const foot = footnote(s, false);
  header(c, s, foot);
  const top = 222;
  rows(
    c,
    s,
    all,
    { x: M + 30, y: top, w: W - M * 2 - 60, h: (foot ? H - 92 : H - 48) - top },
    all.length > 3 ? 150 : 96,
  );
}

/** Before anyone has moved: the game's icon and who is asking. */
function welcome(c: Canvas, s: MatchSummary, all: Player[], icon: Uint8Array | null) {
  const side = 340;
  const ix = 110;
  const iy = (H - side) / 2 - 6;
  c.inked(rect(ix, iy, side, side, 56), PAPER, INK, 8, 14);
  if (icon) c.paste(icon, ICON_SIDE, ix + (side - ICON_SIDE) / 2, iy + (side - ICON_SIDE) / 2);
  else {
    const cx = ix + side / 2;
    const cy = iy + side / 2;
    c.inked(rect(cx - 10, cy - 110, 130, 130, 28), FAINT, INK, 7, 8);
    token(c, { name: '', seat: 0 }, cx - 50, cy + 10, 62);
    token(c, { name: '', seat: 1 }, cx + 52, cy + 62, 52);
  }
  const x = ix + side + 70;
  const w = W - x - 80;
  const size = fit(s.game, w, 96, 68);
  const lines = wrap(s.game, w, size, 2);
  const others = all.filter((p) => !p.open && p.name !== s.host);
  const more = others.length ? `with ${others.map((p) => p.name).join(', ')}` : '';
  const block = lines.length * size * 1.06 + 30 + 76 + (more ? 60 : 0);
  let y = (H - block) / 2 - 6;
  for (const l of lines) {
    text(c, l, x, y + capHeight(size), { size, color: INK });
    y += size * 1.06;
  }
  y += 30;
  if (s.phase === 'invite' || s.phase === 'ended') pill(c, s, x, y + 38, w, 'left', 76);
  else mid(c, s.note ?? 'About to start', x, y + 38, 44, { width: w });
  if (more) mid(c, more, x + 4, y + 76 + 50, 34, { face: 'body', width: w });
}

/** A PNG of where a table stands. `icon` is the game's, on white and `ICON_SIDE` pixels square. */
export function drawSummary(
  given: MatchSummary,
  sketch: Sketch | null,
  icon: Uint8Array | null,
): Buffer {
  const s = legible(given);
  const c = new Canvas(W, H, PAPER);
  const all = s.players.map((p, i) => ({ ...p, seat: i }));

  if (sketch && sketch.cols / sketch.rows >= 2 && all.length <= 4) {
    withWideBoard(c, s, all, sketch);
  } else if (sketch) {
    withBoard(c, s, all, sketch);
  } else if (
    s.phase === 'ended' ||
    (all.length < 2 && s.phase !== 'over') ||
    (s.phase === 'invite' && !s.moves)
  ) {
    welcome(c, s, all, icon);
  } else {
    if (all.length === 2) faceOff(c, s, all);
    else standings(c, s, all);
  }
  return c.png();
}

/** Five steps down from first place, with the player's own raised in gold. */
function steps(c: Canvas, rank: number, { x, y, w, h }: Box) {
  const gap = 12;
  const each = (w - gap * (TOP_PLACES - 1)) / TOP_PLACES;
  const floor = y + h;
  for (let i = 0; i < TOP_PLACES; i++) {
    const left = x + i * (each + gap);
    const tall = h - i * (h * 0.13);
    const mine = i + 1 === rank;
    const top = floor - tall;
    const cx = left + each / 2;
    const shape = rect(left, top, each, tall, 16);
    if (mine) c.inked(shape, HOLD, INK, 6, 10);
    else c.fill(shape, SOFT);
    mid(c, String(i + 1), cx, top + 36, mine ? 38 : 30, {
      align: 'center',
      color: mine ? INK : FAINT,
    });
    if (!mine) continue;
    if (rank === 1) crown(c, cx, top - 40, 32);
    else c.inked(outset(emblem(5, cx, top - 42, 28), 5), HOLD, INK, 5, 4);
  }
}

/** A PNG of one player's place near the top of a leaderboard. `face` is their profile picture. */
export function drawPlace(
  p: PlaceSummary,
  icon: Uint8Array | null,
  face: Uint8Array | null = null,
): Buffer {
  const c = new Canvas(W, H, PAPER);
  const game = drawableText(p.game) || 'Zolvery';
  const player = drawableText(p.player) || 'A player';
  const board = drawableText(p.board) || 'Score';
  const side = 420;
  const sx = W - M - side - 16;
  const x = M + 20;
  const w = sx - x - 60;

  avatar(c, { name: p.player, face }, sx + side / 2, 164, 124, HOLD);
  steps(c, p.rank, { x: sx, y: 396, w: side, h: 178 });

  let left = x;
  if (icon) {
    const box = 88;
    const art = 72;
    c.inked(rect(x, 48, box, box, 20), PAPER, INK, 5, 6);
    c.paste(scaled(icon, ICON_SIDE, art), art, x + (box - art) / 2, 48 + (box - art) / 2);
    left += box + 22;
  }
  mid(c, game, left, 92, 56, { width: x + w - left, least: 38 });
  label(c, 'Global leaderboard', HOLD, true, x, 194, w, 'left', 56);
  const big = mid(c, ordinal(p.rank), x - 4, 326, 164);
  const of = field(p);
  if (of) mid(c, of, x + big + 22, 358, 40, { face: 'body', color: MUTED, width: w - big - 22 });
  mid(c, player, x, 448, 56, { width: w, least: 38 });
  mid(c, `${board}: ${result(p)}`, x, 510, 36, { face: 'body', width: w, least: 28 });
  mid(c, p.when, x, 558, 30, { face: 'body', color: MUTED, width: w });
  return c.png();
}

/** Lines of text in the largest size that fits a box. Returns where they end. */
function paragraph(
  c: Canvas,
  given: string[],
  { x, y, w, h }: Box,
  o: { size: number; least: number; face: Face; color?: Rgb; center?: boolean },
) {
  const lay = (size: number) => {
    const most = Math.max(1, Math.floor(h / (size * 1.3)));
    const out: string[] = [];
    for (const l of given) out.push(...wrap(l, w, size, most + 1, o.face));
    return { out, most };
  };
  let size = o.size;
  let set = lay(size);
  while (set.out.length > set.most && size > o.least) {
    size = Math.max(o.least, size - 4);
    set = lay(size);
  }
  const lines = set.out.slice(0, set.most);
  if (set.out.length > set.most)
    lines[lines.length - 1] = cut(
      `${lines[lines.length - 1]} ${set.out[set.most]}`,
      w,
      size,
      o.face,
    );
  const step = size * 1.3;
  const top = o.center ? y + (h - lines.length * step) / 2 : y;
  lines.forEach((l, i) => {
    mid(c, l, o.center ? x + w / 2 : x, top + step * (i + 0.5), size, {
      face: o.face,
      color: o.color ?? INK,
      align: o.center ? 'center' : 'left',
    });
  });
  return top + lines.length * step;
}

/** A PNG of one shared entry. */
export function drawEntry(
  e: EntrySummary,
  icon: Uint8Array | null,
  face: Uint8Array | null = null,
): Buffer {
  const c = new Canvas(W, H, PAPER);
  const clean = (s?: string) => (s && drawableText(s)) || '';
  const game = clean(e.game) || 'Zolvery';
  const player = clean(e.player) || 'A player';
  const prompt = clean(e.prompt);
  const title = clean(e.title);
  const lines = e.lines.map(clean).filter(Boolean);
  const choices = (e.choices ?? []).map(clean);
  const paired = choices.length === 2 && choices.every(Boolean);
  const caption = clean(e.caption);
  const call = clean(e.call);
  const foot = clean(e.foot);

  const head = (x: number, y: number, w: number) => {
    let left = x;
    if (icon) {
      c.inked(rect(x, y - 32, 64, 64, 16), PAPER, INK, 4, 5);
      c.paste(scaled(icon, ICON_SIDE, 52), 52, x + 6, y - 26);
      left += 84;
    }
    mid(c, game, left, y, 46, { width: x + w - left, least: 32 });
  };
  const byline = (x: number, y: number, w: number) => {
    avatar(c, { name: e.player, face }, x + 30, y, 30);
    mid(c, player, x + 78, y - 14, 34, { width: w - 78, least: 26 });
    mid(c, foot, x + 78, y + 20, 26, { face: 'body', color: MUTED, width: w - 78, least: 22 });
  };
  const tag = (x: number, y: number, w: number) =>
    label(c, call, e.placed ? HOLD : INK, !!e.placed, x, y, w, 'left', 54);

  if (e.scene) {
    const s = e.scene;
    const pad = 20;
    const k = Math.min((640 - pad * 2) / s.width, (H - 96 - pad * 2) / s.height);
    const sw = Math.max(1, Math.round(s.width * k));
    const sh = Math.max(1, Math.round(s.height * k));
    const bw = Math.max(sw + pad * 2, 320);
    const bh = Math.max(sh + pad * 2, 320);
    const bx = M;
    const by = Math.round((H - bh) / 2) - 5;
    c.inked(rect(bx, by, bw, bh, 28), PAPER, INK, 6, 10);
    drawScene(c, s, bx + Math.round((bw - sw) / 2), by + Math.round((bh - sh) / 2), sw, sh, k);

    const x = bx + bw + 48;
    const w = W - x - M;
    head(x, 88, w);
    let y = 150;
    if (call) {
      tag(x, y + 30, w);
      y += 84;
    }
    const floor = H - 150;
    if (prompt) {
      y = paragraph(
        c,
        [prompt],
        { x, y, w, h: 80 },
        { size: 30, least: 26, face: 'body', color: MUTED },
      );
      y += 14;
    }
    const rest = [
      ...lines,
      ...(paired ? [choices.join(' or ')] : []),
      ...(caption ? [caption] : []),
    ];
    if (title) {
      y = paragraph(
        c,
        [title],
        { x, y, w, h: Math.min(170, floor - y - (rest.length ? 80 : 0)) },
        { size: 56, least: 32, face: 'display' },
      );
      y += 10;
    }
    if (rest.length && floor - y > 40)
      paragraph(
        c,
        rest,
        { x, y, w, h: floor - y },
        { size: title ? 34 : 44, least: 26, face: 'body' },
      );
    byline(x, H - 92, w);
    return c.png();
  }

  const x = M + 12;
  const w = W - x * 2;
  const room = call ? 420 : 0;
  head(x, 80, w - room);
  if (call) {
    const tw = label(c, call, INK, !!e.placed, -W, -200, room - 20, 'left', 54);
    tag(x + w - tw, 80, room - 20);
  }
  const top = 140;
  const card = { x, y: top, w, h: H - top - 140 };
  c.inked(rect(card.x, card.y, card.w, card.h, 28), PAPER, INK, 6, 10);
  const inner = { x: x + 44, y: top + 28, w: w - 88, h: card.h - 56 };
  if (prompt) {
    mid(c, prompt, W / 2, inner.y + 18, 30, {
      align: 'center',
      face: 'body',
      color: MUTED,
      width: inner.w,
      least: 24,
    });
    inner.y += 50;
    inner.h -= 50;
  }
  if (caption && (lines.length || paired || title)) {
    mid(c, caption, W / 2, inner.y + inner.h - 14, 26, {
      align: 'center',
      face: 'body',
      color: MUTED,
      width: inner.w,
      least: 22,
    });
    inner.h -= 42;
  }
  if (paired) {
    const above = [title, ...lines].filter(Boolean);
    if (above.length) {
      const end = paragraph(
        c,
        above,
        { ...inner, h: 90 },
        { size: 36, least: 26, face: 'display', center: true },
      );
      inner.h -= end - inner.y + 14;
      inner.y = end + 14;
    }
    const gap = 90;
    const each = (inner.w - gap) / 2;
    const tall = Math.min(inner.h - 10, 220);
    const at = inner.y + (inner.h - tall) / 2 - 4;
    choices.forEach((ch, i) => {
      const left = inner.x + i * (each + gap);
      c.inked(rect(left, at, each, tall, 22), PAPER, INK, 5, 7);
      paragraph(
        c,
        [ch],
        { x: left + 24, y: at + 14, w: each - 48, h: tall - 28 },
        { size: 44, least: 24, face: 'display', center: true },
      );
    });
    mid(c, 'or', W / 2, at + tall / 2, 34, { align: 'center', color: MUTED });
  } else {
    const body = lines.length || title ? lines : [caption || 'Take a look'];
    if (title && body.length) {
      mid(c, title, W / 2, inner.y + 26, 46, { align: 'center', width: inner.w, least: 30 });
      inner.y += 66;
      inner.h -= 66;
    }
    paragraph(c, body.length ? body : [title], inner, {
      size: body.length > 2 ? 46 : 64,
      least: 24,
      face: body.join(' ').length > 160 ? 'body' : 'display',
      center: true,
    });
  }
  byline(x, H - 72, w);
  return c.png();
}
