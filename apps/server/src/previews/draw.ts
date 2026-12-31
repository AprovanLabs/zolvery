// Draws a table's summary in the house style: ink outlines, flat color, hard shadows.
import {
  type MatchSummary,
  PREVIEW_SIZE,
  type Sketch,
  type SketchCell,
  type SketchPiece,
} from 'zolvery/platform';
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
import { ICON_SIDE } from './files';
import { aside, score, scored, verdict, whose } from './summary';
import { capHeight, drawableText, type Face, fit, measure, text, wrap } from './text';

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
function board(c: Canvas, s: Sketch, accent: Rgb, box: Box) {
  const look = s.look ?? 'tiles';
  const gap = look === 'tiles' ? 0.08 : 0;
  const pad = 0.22;
  const size = Math.min(150, box.h / (s.rows + pad * 2), box.w / (s.cols + pad * 2));
  const bw = (s.cols + pad * 2) * size;
  const bh = (s.rows + pad * 2) * size;
  const left = box.x + (box.w - bw) / 2;
  const top = box.y + (box.h - bh) / 2;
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
}

/** A game's main color and its icon on white, `ICON_SIDE` pixels square. */
export interface Art {
  color: Rgb;
  icon: Uint8Array;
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
  const fill = over ? HOLD : s.phase === 'playing' && up.length === 1 ? seat(up[0]) : INK;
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

/** Confetti around the edges of a finished match. */
function confetti(c: Canvas, avoid: Box[]) {
  let n = 7;
  const next = () => {
    n = (n * 1103515245 + 12345) % 2147483648;
    return n / 2147483648;
  };
  for (let i = 0; i < 70; i++) {
    const x = next() * W;
    const y = next() * H;
    const r = 7 + next() * 9;
    const a = next() * Math.PI;
    const k = Math.floor(next() * 6);
    if (avoid.some((b) => x > b.x - 20 && x < b.x + b.w + 20 && y > b.y - 20 && y < b.y + b.h + 20))
      continue;
    const shape =
      i % 3 === 0
        ? circle(x, y, r * 0.8)
        : line(
            x - Math.cos(a) * r,
            y - Math.sin(a) * r,
            x + Math.cos(a) * r,
            y + Math.sin(a) * r,
            r,
          );
    c.inked(outset(shape, 3), i % 4 === 0 ? HOLD : seat(k), INK, 3);
  }
}

const lit = (p: Player) => !!(p.turn || p.won);
const cardFill = (p: Player) =>
  p.won ? mix(HOLD, PAPER, 0.55) : p.turn ? mix(seat(p.seat), PAPER, 0.3) : PAPER;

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

function withBoard(c: Canvas, s: MatchSummary, all: Player[], b: Sketch, accent: Rgb) {
  const side = 540;
  const x = M + side + 48;
  const w = W - x - M;
  board(c, b, accent, { x: M - 8, y: 36, w: side, h: H - 84 });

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

function withWideBoard(c: Canvas, s: MatchSummary, all: Player[], b: Sketch, accent: Rgb) {
  const n = Math.min(all.length, 4);
  const foot = footnote(s, n <= 2);
  const pw = pill(c, s, -W, -200, 560, 'left', 64);
  pill(c, s, W - M - pw, 70, 560, 'left', 64);
  const room = W - M * 2 - pw - 30;
  if (foot) {
    mid(c, s.game, M, 52, 54, { width: room });
    mid(c, foot, M + 2, 102, 28, { face: 'body', width: room });
  } else mid(c, s.game, M, 70, 60, { width: room });
  board(c, b, accent, { x: M, y: 134, w: W - M * 2, h: 322 });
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

/** Keeps confetti off the words above and below the players. */
function aroundHeader(s: MatchSummary, foot: string, bottom: number): Box[] {
  const most = W - M * 4;
  const across = (w: number, y: number, h: number) => ({ x: (W - w) / 2, y, w, h });
  return [
    across(Math.min(most, measure(s.game, 64)), 44, 64),
    across(Math.min(most, measure(status(s), 36) + 100), 126, 76),
    { x: M + 30, y: 222, w: W - M * 2 - 60, h: bottom - 222 },
    ...(foot ? [across(Math.min(most, measure(foot, 32, 'body')), H - 70, 40)] : []),
  ];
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
  mid(c, 'vs', W / 2, top + h / 2, 48, { align: 'center' });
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
function welcome(c: Canvas, s: MatchSummary, all: Player[], art: Art | null, accent: Rgb) {
  const side = 340;
  const ix = 110;
  const iy = (H - side) / 2 - 6;
  c.inked(rect(ix, iy, side, side, 56), PAPER, INK, 8, 14);
  if (art) c.paste(art.icon, ICON_SIDE, ix + (side - ICON_SIDE) / 2, iy + (side - ICON_SIDE) / 2);
  else {
    const cx = ix + side / 2;
    const cy = iy + side / 2;
    c.inked(rect(cx - 10, cy - 110, 130, 130, 28), accent, INK, 7, 8);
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

/** A PNG of where a table stands. */
export function drawSummary(given: MatchSummary, sketch: Sketch | null, art: Art | null): Buffer {
  const s = legible(given);
  const shift = [...given.game].reduce((n, ch) => n + ch.charCodeAt(0), 0);
  const accent = sketch
    ? (ACCENTS[sketch.accent ?? 'sky'] ?? ACCENTS.sky)
    : (art?.color ?? seat(shift));
  const c = new Canvas(W, H, mix(accent, PAPER, 0.42));
  const all = s.players.map((p, i) => ({ ...p, seat: i }));
  const won = s.phase === 'over' && all.some((p) => p.won);

  if (sketch && sketch.cols / sketch.rows >= 2 && all.length <= 4) {
    if (won) confetti(c, [{ x: M, y: 36, w: W - M * 2, h: H - 72 }]);
    withWideBoard(c, s, all, sketch, accent);
  } else if (sketch) {
    if (won) confetti(c, [{ x: M, y: 36, w: W - M * 2, h: H - 72 }]);
    withBoard(c, s, all, sketch, accent);
  } else if (
    s.phase === 'ended' ||
    (all.length < 2 && s.phase !== 'over') ||
    (s.phase === 'invite' && !s.moves)
  ) {
    welcome(c, s, all, art, accent);
  } else {
    if (won) {
      const foot = all.length === 2 ? (aside(s) ?? '') : footnote(s, false);
      confetti(c, aroundHeader(s, foot, foot ? H - 84 : H - 40));
    }
    if (all.length === 2) faceOff(c, s, all);
    else standings(c, s, all);
  }
  return c.png();
}
