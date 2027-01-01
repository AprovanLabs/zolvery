// Draws a table's summary in the house style: ink outlines, flat color, hard shadows.
import { createHash } from 'node:crypto';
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
import {
  artMarks,
  type PieceArt,
  type WidgetBoard,
  type WidgetCell,
  type WidgetFrame,
} from 'zolvery/runtime';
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
import { drawScene, drawStencil } from './scene';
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

const hex = (c: Rgb) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/** A game's own drawing of a piece, centered on `x`, `y`. */
function drawn(c: Canvas, art: PieceArt, p: SketchPiece, x: number, y: number, size: number) {
  const dark = p.seat === undefined && p.tone === 'dark';
  const fill = p.seat !== undefined ? seat(p.seat) : TONES[p.tone ?? 'light'];
  const colors = { fill: hex(fill), ink: hex(INK), detail: hex(dark ? PAPER : INK), dark };
  let name = names.get(art);
  if (!name) {
    name = createHash('sha1').update(JSON.stringify(art)).digest('base64');
    names.set(art, name);
  }
  const side = Math.round(size);
  drawStencil(
    c,
    `${name}:${colors.fill}:${dark}`,
    () => artMarks(art, colors),
    Math.round(x - side / 2),
    Math.round(y - side / 2),
    side,
    side / 100,
  );
}
const names = new WeakMap<PieceArt, string>();

/** How a board looks while someone plays on it, in the colors of the app's own boards. */
const PLAY = {
  dark: rgb('#c9cfdc'),
  last: rgb('#cfdcff'),
  lastDark: rgb('#9fb5ee'),
  alert: rgb('#ff7b72'),
};

interface Playing {
  held: number | null;
  targets: readonly number[];
  art: Record<string, PieceArt>;
}

const spanOf = (cell: SketchCell | null) => Math.max(1, Math.min(4, cell?.span ?? 1));

type Box = { x: number; y: number; w: number; h: number };

/**
 * Draws a sketch centered in a box. With `play`, the cells fill the box
 * exactly and take the look of a board in play.
 */
function board(c: Canvas, s: Sketch | WidgetBoard, box: Box, play?: Playing) {
  const accent = ACCENTS[s.accent ?? 'stone'] ?? ACCENTS.stone;
  const look = s.look ?? 'tiles';
  const gap = look === 'tiles' ? 0.08 : 0;
  const pad = play ? 0 : 0.22;
  const size = Math.min(
    play ? Infinity : 150,
    box.h / (s.rows + pad * 2),
    box.w / (s.cols + pad * 2),
  );
  const bw = (s.cols + pad * 2) * size;
  const bh = (s.rows + pad * 2) * size;
  const left = box.x + (box.w - bw) / 2;
  const top = box.y + (box.h - bh) / 2;
  const edge = Math.max(4, Math.min(7, size * 0.08));
  const surface = look === 'holes' ? RULE : SOFT;
  if (play) c.fill(rect(left, top, bw, bh), look === 'tiles' ? PAPER : surface);
  else c.inked(rect(left, top, bw, bh, Math.min(32, size * 0.35)), surface, INK, edge, 10);

  const ox = left + pad * size;
  const oy = top + pad * size;
  const ruled = look === 'framed' || look === 'checkered';
  if (ruled && play) c.fill(rect(ox, oy, bw, bh), INK);
  else if (ruled) c.fill(rect(ox - 3, oy - 3, s.cols * size + 6, s.rows * size + 6, 8), INK);

  const cells: (WidgetCell | null)[] = s.cells;
  const fills: Rgb[] = [];
  cells.forEach((cell, i) => {
    if (cell?.off) return;
    const row = Math.floor(i / s.cols);
    const col = i % s.cols;
    const x = ox + col * size;
    const y = oy + row * size;
    const dark = look === 'checkered' && (s.rows - 1 - row + col) % 2 === 0;
    let fill = dark ? (play && !s.accent ? PLAY.dark : mix(accent, INK, 0.85)) : PAPER;
    if (cell?.tint !== undefined)
      fill = cell.tint === 'accent' ? mix(accent, PAPER, 0.75) : mix(seat(cell.tint), PAPER, 0.45);
    if (cell?.last) fill = play ? (dark ? PLAY.lastDark : PLAY.last) : mix(HOLD, PAPER, 0.7);
    if (cell?.won) fill = HOLD;
    if (play) {
      if (cell?.alert) fill = PLAY.alert;
      if (play.held === i) fill = HOLD;
      fills[i] = fill;
    }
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
  const center = (i: number) => [
    ox + ((i % s.cols) + 0.5) * size,
    oy + (Math.floor(i / s.cols) + spanOf(cells[i]) / 2) * size,
  ];
  // Marks go under the pieces, so a ring frames what can be taken.
  for (const i of play?.targets ?? []) {
    const [x, y] = center(i);
    const under = fills[i] ?? PAPER;
    if (cells[i]?.piece)
      c.fill(band(circle(x, y, size * 0.42), size * 0.08), mix(INK, under, 0.55));
    else c.fill(circle(x, y, size * 0.14), mix(INK, under, 0.4));
  }
  cells.forEach((cell, i) => {
    if (!cell?.piece || cell.off) return;
    const [x, y] = center(i);
    const name = cell.piece.art;
    const art = play && name && Object.hasOwn(play.art, name) ? play.art[name] : null;
    if (art) {
      const up = play!.held === i;
      drawn(c, art, cell.piece, x, up ? y - size * 0.04 : y, size * (up ? 0.94 : 0.88));
    } else piece(c, cell.piece, x, y, size, spanOf(cell));
  });
}

/** A PNG of a widget's board alone. Its cells divide the picture evenly. */
export function drawBoard(
  { board: b, held, targets }: Pick<WidgetFrame, 'board' | 'held' | 'targets'>,
  art: Record<string, PieceArt>,
  side: number,
): Buffer {
  const size = Math.floor(side / Math.max(b.rows, b.cols));
  const w = size * b.cols;
  const h = size * b.rows;
  const c = new Canvas(w, h, PAPER);
  board(c, b, { x: 0, y: 0, w, h }, { held, targets, art });
  return c.png();
}

const { width: W, height: H } = PREVIEW_SIZE;
const M = 52;
const MUTED = rgb('#55555c');

type Player = MatchSummary['players'][number] & {
  seat: number;
  /** The name as written, for the avatar's initial. */
  called: string;
  face: Uint8Array | null;
};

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
  // Pictures land on whole pixels.
  x = Math.round(x);
  y = Math.round(y);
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

/** A player at a table, ringed in their seat's color. */
function token(c: Canvas, p: Player, x: number, y: number, r: number) {
  if (!p.open) return avatar(c, { name: p.called, face: p.face }, x, y, r, seat(p.seat));
  c.inked(circle(x, y, r), PAPER, INK, Math.max(3, r * 0.1));
  mid(c, '?', x, y, r * 1.1, { align: 'center' });
}

type Icon = Uint8Array | null;

/** The room `badge()` takes. */
const badgeRoom = (icon: Icon, box = 88) => (icon ? box + Math.round(box * 0.25) : 0);

/** A game's icon in a small frame beside its name, centered on `y`. Returns the room it takes. */
function badge(c: Canvas, icon: Icon, x: number, y: number, box = 88) {
  if (!icon) return 0;
  const inset = Math.round(box * 0.09);
  const art = box - inset * 2;
  const left = Math.round(x);
  const top = Math.round(y - box / 2);
  c.inked(rect(left, top, box, box, box * 0.23), PAPER, INK, box * 0.057, box * 0.068);
  c.paste(scaled(icon, ICON_SIDE, art), art, left + inset, top + inset);
  return badgeRoom(icon, box);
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
  host?: Player,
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
  return label(c, words, fill, crowned, x, y, most, align, h, host);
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
  who?: Player,
) {
  const ink = fill === INK ? PAPER : INK;
  const padX = h * 0.42;
  const lead = who ? h * 1.2 - padX : crowned ? h * 0.62 : 0;
  const room = most - padX * 2 - lead;
  const size = fit(words, room, h * 0.52, h * 0.36);
  const w = Math.min(most, measure(words, size) + padX * 2 + lead);
  const left = align === 'center' ? x - w / 2 : x;
  c.inked(rect(left, y - h / 2, w, h, h / 2), fill, INK, 5, 6);
  if (who) token(c, who, left + h / 2, y, h * 0.6);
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
  const ar = Math.min(h * 0.37, 52, w * 0.11);
  const ax = x + Math.max(12, h * 0.14);
  token(c, p, ax + ar, cy - 1, ar);
  const left = ax + ar * 2 + Math.max(12, h * 0.14);
  if (w < 300 && p.score !== undefined) {
    // Too narrow for one line, so the score goes under the name.
    const room = x + w - 14 - left;
    mid(c, p.name, left, cy - h * 0.2, 30, { width: room, least: 24 });
    mid(c, score(p.score), left, cy + h * 0.16, 50, { width: room });
    return;
  }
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
  const shown = all.slice(0, MOST_ROWS);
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
      // In two columns a unit would crowd out the name, so the footnote says it.
      h >= 120 && cols === 1 ? s.unit : undefined,
    );
  });
}

/** The line under the players. */
function footnote(s: MatchSummary, unitShown: boolean) {
  const unit = !unitShown && scored(s) && s.unit && s.unit !== 'points' ? s.unit : null;
  const said = unit && unit[0].toUpperCase() + unit.slice(1);
  return [aside(s), said].filter(Boolean).join(' · ');
}

/** The most players each layout lists, and the most profile pictures one card loads. */
const MOST_ROWS = 12;
const MOST_ACROSS = 4;
const MOST_FACES = 4;

function withBoard(c: Canvas, s: MatchSummary, all: Player[], b: Sketch, icon: Icon) {
  const side = 540;
  const x = M + side + 48;
  const w = W - x - M;
  board(c, b, { x: M - 8, y: 36, w: side, h: H - 84 });

  const room = w - badgeRoom(icon);
  const most = all.length > 3 ? 1 : 2;
  let title = fit(s.game, room, 64, icon && most === 1 ? 34 : 44);
  let lines = wrap(s.game, room, title, most);
  if (icon && lines.length > 1) {
    title = Math.min(title, 50);
    lines = wrap(s.game, room, title, most);
  }
  const block = capHeight(title) + (lines.length - 1) * title * 1.08;
  const tallHead = icon ? Math.max(88, block) : block;
  const cy = (icon ? 44 : 50) + tallHead / 2;
  const tx = x + badge(c, icon, x, cy);
  let y = cy - block / 2;
  for (const l of lines) {
    text(c, l, tx, y + capHeight(title), { size: title, color: INK });
    y += title * 1.08;
  }
  const tall = all.length <= 2;
  y = icon ? cy + tallHead / 2 + 26 : y + 6;
  pill(c, s, x, y + 34, w);
  y += 68 + (tall ? (icon ? 28 : 34) : 26);

  const foot = footnote(s, tall);
  const bottom = H - 48 - (foot ? 52 : 0);
  rows(c, s, all, { x, y, w, h: bottom - y });
  if (foot) mid(c, foot, x + 4, H - 66, 32, { face: 'body', width: w });
}

function withWideBoard(c: Canvas, s: MatchSummary, all: Player[], b: Sketch, icon: Icon) {
  const n = Math.min(all.length, MOST_ACROSS);
  const foot = footnote(s, n <= 2);
  const pw = pill(c, s, -W, -200, 560, 'left', 64);
  pill(c, s, W - M - pw, 70, 560, 'left', 64);
  const x = M + badge(c, icon, M, 70, 84);
  const room = W - M - x - pw - 30;
  if (foot) {
    mid(c, s.game, x, 52, 54, { width: room });
    mid(c, foot, x + 2, 102, 28, { face: 'body', width: room });
  } else mid(c, s.game, x, 70, 60, { width: room });
  board(c, b, { x: M, y: 138, w: W - M * 2, h: 318 });
  const gap = 24;
  const w = (W - M * 2 - gap * (n - 1)) / n;
  all.slice(0, n).forEach((p, i) => {
    row(c, p, { x: M + i * (w + gap), y: 480, w, h: 112 }, n <= 2 ? s.unit : undefined);
  });
}

function header(c: Canvas, s: MatchSummary, foot: string, icon: Icon) {
  const box = 92;
  const lead = badgeRoom(icon, box);
  const room = W - M * 4 - lead;
  const size = fit(s.game, room, 64, 64 * 0.7);
  const tw = Math.min(room, measure(s.game, size));
  const x = (W - lead - tw) / 2;
  badge(c, icon, x, 76, box);
  mid(c, s.game, x + lead, 76, size, { width: room + 1, least: size });
  pill(c, s, W / 2, 172, W - M * 4, 'center', 62);
  if (foot) mid(c, foot, W / 2, H - 44, 32, { align: 'center', face: 'body', width: W - M * 4 });
}

/** Two players face to face, with their scores large. */
function faceOff(c: Canvas, s: MatchSummary, all: Player[], icon: Icon) {
  const foot = aside(s) ?? '';
  header(c, s, foot, icon);
  const gap = 110;
  const w = (W - M * 2 - 40 - gap) / 2;
  const top = 232;
  const h = (foot ? H - 90 : H - 48) - top;
  const r = 72;
  const room = w - r * 2 - 96;
  // Both scores share one size.
  const big = Math.min(
    140,
    ...all.map((p) => (p.score === undefined ? 140 : fit(score(p.score), room, 140, 56))),
  );
  all.forEach((p, i) => {
    const x = M + 20 + i * (w + gap);
    const cx = x + w / 2;
    const on = lit(p);
    c.inked(rect(x, top, w, h, 34), cardFill(p), INK, 6, on ? 12 : 6);
    const at = top + (h - 84) / 2 + 10;
    const ax = p.score !== undefined ? x + 40 + r : cx;
    const ar = p.score !== undefined ? r : Math.min(80, (h - 120) / 2);
    token(c, p, ax, at, ar);
    if (p.won) crown(c, ax - ar * 0.62, at - ar * 0.78, 30);
    if (p.score !== undefined) {
      const sx = x + 40 + r * 2 + 24 + room / 2;
      mid(c, score(p.score), sx, s.unit ? at - 18 : at, big, {
        align: 'center',
        width: room,
        least: 56,
      });
      if (s.unit)
        mid(c, s.unit, sx, at - 18 + capHeight(big) / 2 + 30, 30, {
          align: 'center',
          face: 'body',
          color: MUTED,
          width: room,
        });
    }
    mid(c, p.name, cx, top + h - 52, 50, { align: 'center', width: w - 60, least: 34 });
  });
  mid(c, s.coop ? '&' : 'vs', W / 2, top + h / 2, 48, { align: 'center' });
}

function standings(c: Canvas, s: MatchSummary, all: Player[], icon: Icon) {
  const foot = footnote(s, false);
  header(c, s, foot, icon);
  const top = 228;
  rows(
    c,
    s,
    all,
    { x: M + 30, y: top, w: W - M * 2 - 60, h: (foot ? H - 84 : H - 44) - top },
    all.length > 3 ? 150 : 96,
  );
}

/** Before anyone has moved: the game's icon and who is asking. */
function welcome(c: Canvas, s: MatchSummary, all: Player[], icon: Icon, host?: Player) {
  const side = 340;
  const ix = 110;
  const iy = (H - side) / 2 - 6;
  c.inked(rect(ix, iy, side, side, 56), PAPER, INK, 8, 14);
  if (icon) c.paste(icon, ICON_SIDE, ix + (side - ICON_SIDE) / 2, iy + (side - ICON_SIDE) / 2);
  else {
    const cx = ix + side / 2;
    const cy = iy + side / 2;
    c.inked(rect(cx - 10, cy - 110, 130, 130, 28), FAINT, INK, 7, 8);
    for (const [n, x, y, r] of [
      [0, cx - 50, cy + 10, 62],
      [1, cx + 52, cy + 62, 52],
    ]) {
      c.inked(circle(x, y, r), seat(n), INK, r * 0.13, r * 0.1);
      c.fill(emblem(n, x, y, r * 0.4), INK);
    }
  }
  const x = ix + side + 70;
  const w = W - x - 80;
  const size = fit(s.game, w, 96, 68);
  const lines = wrap(s.game, w, size, 2);
  const others = all.filter((p) => !p.open && p !== host);
  const more = others.length ? `with ${others.map((p) => p.name).join(', ')}` : '';
  const block = lines.length * size * 1.06 + 36 + 88 + (more ? 64 : 0);
  let y = (H - block) / 2 - 6;
  for (const l of lines) {
    text(c, l, x, y + capHeight(size), { size, color: INK });
    y += size * 1.06;
  }
  y += 36;
  if (s.phase === 'invite' || s.phase === 'ended')
    pill(c, s, x + (host ? 10 : 0), y + 44, w - (host ? 10 : 0), 'left', 88, host);
  else if (host) {
    token(c, host, x + 44, y + 44, 44);
    mid(c, s.note ?? 'About to start', x + 110, y + 44, 44, { width: w - 110 });
  } else mid(c, s.note ?? 'About to start', x, y + 44, 44, { width: w });
  if (more) mid(c, more, x + 4, y + 88 + 50, 34, { face: 'body', width: w });
}

function layoutOf(s: MatchSummary, sketch: Sketch | null) {
  const n = s.players.length;
  if (sketch) return sketch.cols / sketch.rows >= 2 && n <= MOST_ACROSS ? 'wide' : 'board';
  if (s.phase === 'ended' || (n < 2 && s.phase !== 'over') || (s.phase === 'invite' && !s.moves))
    return 'welcome';
  return n === 2 ? 'pair' : 'rows';
}

/**
 * The players whose profile pictures a table's card shows, at most a few of
 * those it lists. `first` names the likeliest senders of the link.
 */
export function facesFor(
  s: MatchSummary,
  sketch: Sketch | null,
  host: number,
  first: number[],
  has: (i: number) => boolean,
): number[] {
  const layout = layoutOf(s, sketch);
  if (layout === 'welcome') return host >= 0 && has(host) ? [host] : [];
  const listed = s.players
    .slice(0, layout === 'wide' ? MOST_ACROSS : MOST_ROWS)
    .flatMap((p, i) => (!p.open && has(i) ? [i] : []));
  const up = listed.filter((i) => s.players[i].turn || s.players[i].won);
  return [...new Set([...first, host, ...up, ...listed])]
    .filter((i) => listed.includes(i))
    .slice(0, MOST_FACES);
}

/** Who the players of a table are, beyond what its summary says. */
export interface Cast {
  /** Profile pictures in the order of the summary's players. */
  faces?: readonly (Uint8Array | null)[];
  /** Where the host sits among them, or -1. */
  host?: number;
}

/** A PNG of where a table stands. `icon` is the game's, on white and `ICON_SIDE` pixels square. */
export function drawSummary(
  given: MatchSummary,
  sketch: Sketch | null,
  icon: Uint8Array | null,
  {
    faces = [],
    host = given.players.findIndex((p) => !p.open && p.name === given.host),
  }: Cast = {},
): Buffer {
  const s = legible(given);
  const c = new Canvas(W, H, PAPER);
  const all = s.players.map((p, i) => ({
    ...p,
    seat: i,
    called: given.players[i].name,
    face: faces[i] ?? null,
  }));

  switch (layoutOf(s, sketch)) {
    case 'wide':
      withWideBoard(c, s, all, sketch!, icon);
      break;
    case 'board':
      withBoard(c, s, all, sketch!, icon);
      break;
    case 'welcome':
      welcome(c, s, all, icon, all[host]);
      break;
    case 'pair':
      faceOff(c, s, all, icon);
      break;
    default:
      standings(c, s, all, icon);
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

  const left = x + badge(c, icon, x, 92);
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
    const left = x + badge(c, icon, x, y, 64);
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
