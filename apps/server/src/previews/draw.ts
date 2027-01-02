// Draws a table's summary: its board in the house style, with quiet words around it.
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
  WIDGET_CONTRACT,
} from 'zolvery/platform';
import {
  artMarks,
  layPreview,
  type MiniPreview,
  type PieceArt,
  PREVIEW_ROOM,
  previewSide,
  type SceneMark,
  type WidgetBoard,
  type WidgetCell,
  type WidgetFrame,
  type WidgetPiece,
} from 'zolvery/runtime';
import { resizeSquare } from '../core/png';
import { PIXELS_SIDE } from '../pictures/service';
import {
  band,
  Canvas,
  circle,
  cutout,
  line,
  mix,
  outset,
  polygon,
  type Rgb,
  rect,
  rgb,
  type Shape,
  shaped,
  union,
} from './canvas';
import type { EntrySummary } from './entry';
import { ICON_SIDE } from './files';
import { field, type PlaceSummary, result } from './place';
import { drawMarks, drawScene, drawStencil, type MarkImage } from './scene';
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

/** The room around a sketch's cells, in cells. */
const PAD = 0.22;
/** The size of one cell of a sketch in a box. */
const cellOf = (s: Sketch | WidgetBoard, box: Box) =>
  Math.min(150, box.h / (s.rows + PAD * 2), box.w / (s.cols + PAD * 2));

/**
 * Draws a sketch centered in a box. With `play`, the cells fill the box
 * exactly and take the look of a board in play.
 */
function board(c: Canvas, s: Sketch | WidgetBoard, box: Box, play?: Playing) {
  const accent = ACCENTS[s.accent ?? 'stone'] ?? ACCENTS.stone;
  const look = s.look ?? 'tiles';
  const gap = look === 'tiles' ? 0.08 : 0;
  const pad = play ? 0 : PAD;
  const size = play ? Math.min(box.h / s.rows, box.w / s.cols) : cellOf(s, box);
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
    const art = artOf(cell.piece, play?.art);
    if (art) {
      const up = play!.held === i;
      drawn(c, art, cell.piece, x, up ? y - size * 0.04 : y, size * (up ? 0.94 : 0.88));
    } else piece(c, cell.piece, x, y, size, spanOf(cell));
  });
}

const artOf = ({ art }: WidgetPiece, all?: Record<string, PieceArt>) =>
  all && art && Object.hasOwn(all, art) ? all[art] : null;

/** A PNG of one piece alone, over nothing, filling a square. */
export function drawPiece(p: WidgetPiece, all: Record<string, PieceArt>, side: number): Buffer {
  const art = artOf(p, all);
  return cutout(side, (c) => {
    const mid = c.width / 2;
    if (art) drawn(c, art, p, mid, mid, c.width);
    else piece(c, p, mid, mid, c.width, 1);
  });
}

/** Tiles that stand for no one game: the latest match, and a game without art. */
export type StockTile = 'latest' | 'plain';

/**
 * Two players, one behind the other, in ink and white. Drawn in the box and with
 * the outline weight of a game's icon, so it sits well beside them.
 */
function drawLatest(c: Canvas, at: number, side: number) {
  const u = side / 100;
  const half = 2.75 * u;
  const [x, y] = [(v: number) => at + v * u, (v: number) => at + (v - 2) * u];
  /** Shoulders: a box rounded on top and nearly square below. */
  const body = (l: number, t: number, r: number, b: number, k: number): Shape => {
    const top = rect(x(l), y(t), (r - l) * u, (b - t + k) * u, k * u);
    const foot = rect(x(l), y(t), (r - l) * u, (b - t) * u);
    return { box: foot.box, at: (px, py) => Math.max(top.at(px, py), foot.at(px, py)) };
  };
  const player = (shapes: Shape[], fill: Rgb) => {
    for (const s of shapes) c.inked(outset(s, half), fill, INK, 2 * half);
  };
  player([circle(x(67), y(29), 13 * u), body(45, 50, 91, 80, 20)], INK);
  player([circle(x(37), y(35), 16 * u), body(9, 58, 65, 88, 22)], PAPER);
}

/**
 * A finished icon for choosing a widget's game, since some pickers can't style one:
 * a game's art, or a stock drawing, on a white rounded tile with clear corners.
 */
export function drawTile(art: Uint8Array | StockTile): Buffer {
  const n = WIDGET_CONTRACT.icon;
  const tile = rect(0, 0, n, n, n * 0.22);
  const edge = n / 48;
  return shaped(n, RULE, tile, (c) => {
    c.fill(outset(tile, -edge), PAPER);
    const side = Math.round(n * 0.7);
    const at = Math.round((n - side) / 2);
    if (art === 'latest') return drawLatest(c, at, side);
    if (typeof art !== 'string') {
      c.paste(scaled(art, ICON_SIDE, side), side, at, at, rect(at, at, side, side, side * 0.1));
      return;
    }
    const u = n / 100;
    const box = (x: number, y: number, s: number) => rect(x * u, y * u, s * u, s * u, s * u * 0.22);
    const ink = 5 * u;
    for (let i = 0; i < 4; i++)
      c.inked(box(21 + (i % 2) * 31, 21 + (i >> 1) * 31, 27), i === 0 ? SEATS[0] : PAPER, INK, ink);
  });
}

/** A tile small enough for widgets, or null. */
export function widgetTile(art: Uint8Array | StockTile): Buffer | null {
  const body = drawTile(art);
  return body.length > WIDGET_CONTRACT.iconBytes ? null : body;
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
  /** Draws the player's piece in a square, when pieces aren't in seat colors. */
  side?: (x: number, y: number, side: number) => void;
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
 * behind the initial. `flat` leaves off the hard shadow.
 */
function avatar(
  c: Canvas,
  { name, face }: { name: string; face: Uint8Array | null },
  x: number,
  y: number,
  r: number,
  ring: Rgb = SOFT,
  flat = false,
) {
  const w = flat ? Math.max(2.5, Math.min(5, r * 0.07)) : Math.max(3, r * 0.07);
  // Pictures land on whole pixels.
  x = Math.round(x);
  y = Math.round(y);
  c.inked(circle(x, y, r), ring, INK, w, flat ? 0 : Math.max(3, r * 0.1));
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

const lit = (p: Player) => !!(p.won || (p.turn && !p.open));

/** A player at a table, ringed in their seat's color, with a halo while they are up or have won. */
function token(c: Canvas, p: Player, x: number, y: number, r: number, halo = lit(p)) {
  x = Math.round(x);
  y = Math.round(y);
  if (p.open) {
    // A dashed ring holds the place.
    const w = Math.max(3, r * 0.08);
    const n = 10;
    const at = (a: number) => [x + Math.cos(a) * (r - w / 2), y + Math.sin(a) * (r - w / 2)];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const [x0, y0] = at(a);
      const [x1, y1] = at(a + (Math.PI / n) * 0.9);
      c.fill(line(x0, y0, x1, y1, w), mix(FAINT, MUTED, 0.6));
    }
    mid(c, '?', x, y, r, { align: 'center', color: MUTED, face: 'body' });
    return;
  }
  if (halo) {
    const gap = Math.max(3, r * 0.1);
    const w = Math.max(3, Math.min(6, r * 0.09));
    c.fill(band(circle(x, y, r + gap + w / 2), w), INK);
  }
  avatar(c, { name: p.called, face: p.face }, x, y, r, seat(p.seat), true);
  if (p.side) {
    const k = Math.max(12, r * 0.52);
    const [bx, by] = [Math.round(x + r * 0.72), Math.round(y + r * 0.68)];
    c.inked(circle(bx, by, k), PAPER, INK, Math.max(2.5, k * 0.14));
    const side = Math.round(k * 1.6);
    p.side(bx - (side >> 1), by - (side >> 1), side);
  }
}

type Icon = Uint8Array | null;

/** The room `badge()` takes. */
const badgeRoom = (icon: Icon, box = 88, flat = false) =>
  icon ? box + Math.round(box * (flat ? 0.22 : 0.25)) : 0;

/** A game's icon in a small frame beside its name, centered on `y`. Returns the room it takes. */
function badge(c: Canvas, icon: Icon, x: number, y: number, box = 88, flat = false) {
  if (!icon) return 0;
  const inset = flat ? 0 : Math.round(box * 0.09);
  const art = box - inset * 2;
  const left = Math.round(x);
  const top = Math.round(y - box / 2);
  if (!flat) c.inked(rect(left, top, box, box, box * 0.23), PAPER, INK, box * 0.057, box * 0.068);
  c.paste(scaled(icon, ICON_SIDE, art), art, left + inset, top + inset);
  return badgeRoom(icon, box, flat);
}

function crown(c: Canvas, x: number, y: number, r: number, flat = false) {
  c.inked(
    outset(around(x, y, r, CROWN), r * 0.16),
    HOLD,
    INK,
    Math.max(3, r * 0.14),
    flat ? 0 : r * 0.12,
  );
}

/** What is happening now, in a few words. */
function status(s: MatchSummary) {
  if (s.phase === 'over') return verdict(s);
  if (s.phase === 'invite') return `${s.host} invited you`;
  if (s.phase === 'ended') return 'Game ended';
  return whose(s) ?? 'In play';
}

/** A rounded label. Returns its width. */
function label(
  c: Canvas,
  words: string,
  fill: Rgb,
  crowned: boolean,
  x: number,
  y: number,
  most: number,
  h: number,
) {
  const ink = fill === INK ? PAPER : INK;
  const padX = h * 0.42;
  const lead = crowned ? h * 0.62 : 0;
  const room = most - padX * 2 - lead;
  const size = fit(words, room, h * 0.52, h * 0.36);
  const w = Math.min(most, measure(words, size) + padX * 2 + lead);
  c.inked(rect(x, y - h / 2, w, h, h / 2), fill, INK, 5, 6);
  if (crowned) c.fill(around(x + padX + h * 0.2, y - 1, h * 0.27, CROWN), INK);
  mid(c, words, x + padX + lead, y, size, { color: ink, width: room + 1, least: size });
  return w;
}

/** The corner Messages covers with the app's badge. Table cards leave it empty. */
export const BADGE_CORNER = { w: 180, h: 144 };

/** What is happening now, as a headline led by a mark for who is up or has won. */
function headline(
  c: Canvas,
  s: MatchSummary,
  x: number,
  y: number,
  most: number,
  big = 60,
  align: 'left' | 'center' | 'right' = 'left',
) {
  const words = status(s);
  const crowned = s.phase === 'over' && s.players.some((p) => p.won);
  const up = s.players.flatMap((p, i) => (p.turn && !p.open ? [i] : []));
  const dot = s.phase === 'playing' && up.length === 1;
  const lead = crowned ? big * 0.95 : dot ? big * 0.72 : 0;
  const room = most - lead;
  const size = fit(words, room, big, big * 0.62);
  const w = lead + Math.min(room, measure(words, size));
  const left = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
  if (crowned) crown(c, left + big * 0.36, y - big * 0.02, big * 0.31, true);
  if (dot) c.inked(circle(left + big * 0.23, y, big * 0.23), seat(up[0]), INK, big * 0.075);
  mid(c, words, left + lead, y, size, { width: room + 1, least: size });
  return w;
}

/** The game's icon and name, quieter than the headline beneath. */
function byline(
  c: Canvas,
  s: MatchSummary,
  icon: Icon,
  x: number,
  y: number,
  most: number,
  center = false,
) {
  const box = 68;
  const lead = badgeRoom(icon, box, true);
  const room = most - lead;
  const size = fit(s.game, room, 40, 30, 'body');
  const w = lead + Math.min(room, measure(s.game, size, 'body'));
  const left = center ? x - w / 2 : x;
  badge(c, icon, left, y, box, true);
  mid(c, s.game, left + lead, y, size, {
    face: 'body',
    color: MUTED,
    width: room + 1,
    least: size,
  });
}

const rule = (c: Canvas, x: number, y: number, w: number) =>
  c.fill(rect(x, Math.round(y) - 1, w, 2), RULE);

/** Ink for whoever stands out, grey for the rest while someone does. */
const inkFor = (p: Player, all: Player[]) => (p.open || (!lit(p) && all.some(lit)) ? MUTED : INK);

/** One player on a line: mark, name, and score. */
function row(
  c: Canvas,
  p: Player,
  all: Player[],
  { x, y, w, h }: Box,
  unit?: string,
  beside = false,
) {
  const color = inkFor(p, all);
  const cy = y + h / 2;
  const r = Math.min(h * (h < 90 ? 0.34 : 0.3), 44, w * 0.1);
  const ax = x + r * 1.2;
  token(c, p, ax, cy, r);
  const left = ax + r * 1.2 + Math.max(12, h * 0.14);
  let right = x + w;
  if (w < 320 && p.score !== undefined) {
    // Too narrow for one line, so the score goes under the name.
    const room = right - left;
    mid(c, p.name, left, cy - h * 0.2, Math.min(30, h * 0.28), {
      face: 'body',
      color,
      width: room,
      least: Math.min(24, h * 0.24),
    });
    mid(c, score(p.score), left, cy + h * 0.17, Math.min(46, h * 0.4), { color, width: room });
    return;
  }
  if (p.score !== undefined && unit && beside) {
    right -=
      mid(c, unit, right, cy + 6, 30, {
        align: 'right',
        face: 'body',
        color: MUTED,
        width: w * 0.3,
      }) + 12;
    right -= mid(c, score(p.score), right, cy, 60, { align: 'right', color, width: w * 0.3 }) + 20;
  } else if (p.score !== undefined) {
    const big = Math.min(h * (unit ? 0.46 : h < 90 ? 0.58 : 0.52), 76);
    const sw = mid(c, score(p.score), right, unit ? cy - h * 0.11 : cy, big, {
      align: 'right',
      color,
      width: w * 0.36,
    });
    const uw = unit
      ? mid(c, unit, right, cy + h * 0.26, Math.min(28, h * 0.2), {
          align: 'right',
          face: 'body',
          color: MUTED,
          width: w * 0.36,
        })
      : 0;
    right -= Math.max(sw, uw) + 20;
  } else if (p.won && all.filter((o) => o.won).length > 1) {
    // The headline names a lone winner.
    crown(c, right - r * 0.7, cy, r * 0.58, true);
    right -= r * 1.6 + 8;
  }
  const size = Math.min(h * (h < 90 ? 0.46 : 0.4), 48);
  mid(c, p.name, left, cy, size, { face: 'body', color, width: right - left, least: size * 0.75 });
}

/** Players in one or two columns inside a box, divided by hairlines. */
function rows(c: Canvas, s: MatchSummary, all: Player[], box: Box, tallest = 140) {
  const cols = all.length > (box.w > 800 ? 3 : 4) ? 2 : 1;
  const shown = all.slice(0, MOST_ROWS);
  const n = Math.ceil(shown.length / cols);
  const h = Math.min(tallest, box.h / n);
  const gap = box.w > 800 ? 64 : 32;
  const w = (box.w - gap * (cols - 1)) / cols;
  const top = box.y + (box.h - h * n) / 2;
  shown.forEach((p, i) => {
    const x = box.x + (i % cols) * (w + gap);
    const y = top + Math.floor(i / cols) * h;
    if (i >= cols) rule(c, x, y, w);
    // In two columns a unit would crowd out the name, so the footnote says it.
    row(c, p, all, { x, y, w, h }, h >= 120 && cols === 1 ? s.unit : undefined);
  });
}

/** The line under the players. */
function footnote(s: MatchSummary, unitShown: boolean) {
  const unit = !unitShown && scored(s) && s.unit && s.unit !== 'points' ? s.unit : null;
  const said = unit && unit[0].toUpperCase() + unit.slice(1);
  return [aside(s), said].filter(Boolean).join(' · ');
}
const foot = (c: Canvas, words: string, x: number, y: number, w: number, center = false) =>
  mid(c, words, x, y, 32, {
    face: 'body',
    color: MUTED,
    width: w,
    align: center ? 'center' : 'left',
  });

/** The most players each layout lists, and the most profile pictures one card loads. */
const MOST_ROWS = 12;
const MOST_ACROSS = 4;
const MOST_FACES = 4;

const E = 64;

/** What a table's card shows of the match: the summary's sketch or a part of the mini view. */
export type Board = Sketch | MiniPreview;
const isView = (b: Board): b is MiniPreview => 'part' in b;

/** The marks a board draws, to find the pictures they name. */
export function boardMarks(b: Board | null): SceneMark[] {
  if (!b || !isView(b)) return [];
  const sides = (b.sides ?? []).flatMap((_, i) => previewSide(b, i, 20));
  return [...(layPreview(b)?.marks ?? []), ...sides];
}

/** A board ready to draw. */
interface Pictured {
  /** How wide it comes out in the room beside the players. */
  width: number;
  draw(box: Box): void;
}

function pictured(c: Canvas, b: Board, s: MatchSummary, images: ReadonlyMap<string, MarkImage>) {
  if (!isView(b)) {
    const width = (b.cols + PAD * 2) * cellOf(b, { x: 0, y: 0, ...PREVIEW_ROOM.side });
    return { width, draw: (box: Box) => board(c, b, box) };
  }
  const l = layPreview(
    b,
    undefined,
    s.players.map((p) => p.name),
  );
  if (!l) return null;
  const [w, h] = [Math.ceil(l.w * l.k), Math.ceil(l.h * l.k)];
  return {
    // A narrow picture keeps some room around it.
    width: Math.max(w, 380),
    draw: (box: Box) =>
      drawMarks(
        c,
        l.marks,
        Math.round(box.x + (box.w - w) / 2),
        Math.round(box.y + (box.h - h) / 2),
        w,
        h,
        l.k,
        images,
      ),
  };
}

function withBoard(c: Canvas, s: MatchSummary, all: Player[], b: Pictured, icon: Icon) {
  // The board stands on the right, clear of the badge.
  const room = { x: 0, y: 40, w: 540, h: H - 92 };
  const bw = b.width;
  const bx = W - E + 8 - bw;
  b.draw({ ...room, x: bx, w: bw });
  const x = E;
  const w = bx - 56 - x;
  const many = all.length > 3;
  const said = footnote(s, all.length <= 2);
  const top = BADGE_CORNER.h;
  byline(c, s, icon, x, top + 36, w);
  headline(c, s, x, top + (many ? 108 : 120), w, many ? 54 : 64);
  const y = top + (many ? 146 : 170);
  const bottom = H - (many ? 36 : 44) - (said ? 50 : 0);
  rows(c, s, all, { x, y, w, h: bottom - y });
  if (said) foot(c, said, x, H - (many ? 52 : 58), w);
}

function withWideBoard(c: Canvas, s: MatchSummary, all: Player[], b: Pictured, icon: Icon) {
  const n = Math.min(all.length, MOST_ACROSS);
  const said = footnote(s, n <= 2);
  const x = BADGE_CORNER.w + 16;
  const cy = 78;
  const hw = headline(c, s, W - E, cy, 520, 54, 'right');
  const room = W - E - hw - 40 - x;
  if (said) {
    const lead = badge(c, icon, x, cy, 72, true);
    mid(c, s.game, x + lead, cy - 18, 38, {
      face: 'body',
      color: INK,
      width: room - lead,
      least: 28,
    });
    mid(c, said, x + lead, cy + 24, 28, { face: 'body', color: MUTED, width: room - lead });
  } else byline(c, s, icon, x, cy, room);
  b.draw({ x: E, y: 150, w: W - E * 2, h: 300 });
  const gap = n <= 2 ? 96 : 40;
  const w = (W - E * 2 - gap * (n - 1)) / n;
  rule(c, E, 474, W - E * 2);
  all.slice(0, n).forEach((p, i) => {
    row(c, p, all, { x: E + i * (w + gap), y: 482, w, h: 124 }, n <= 2 ? s.unit : undefined, true);
  });
}

function header(c: Canvas, s: MatchSummary, said: string, icon: Icon) {
  const most = W - (BADGE_CORNER.w + 20) * 2;
  byline(c, s, icon, W / 2, 72, most, true);
  headline(c, s, W / 2, 156, most, 64, 'center');
  if (said) foot(c, said, W / 2, H - 50, W - E * 4, true);
}

/** Two players face to face, with their scores large. */
function faceOff(c: Canvas, s: MatchSummary, all: Player[], icon: Icon) {
  const said = aside(s) ?? '';
  header(c, s, said, icon);
  const gap = 120;
  const w = (W - E * 2 - gap) / 2;
  const top = 214;
  const h = (said ? H - 92 : H - 48) - top;
  const cy = top + h / 2;
  const r = 64;
  const room = w - r * 2.4 - 60;
  // Both scores share one size.
  const big = Math.min(
    136,
    ...all.map((p) => (p.score === undefined ? 136 : fit(score(p.score), room, 136, 56))),
  );
  all.forEach((p, i) => {
    const x = E + i * (w + gap);
    const cx = x + w / 2;
    const color = inkFor(p, all);
    if (p.score !== undefined) {
      const at = cy - 40;
      const sw = Math.max(
        Math.min(room, measure(score(p.score), big)),
        s.unit ? Math.min(room, measure(s.unit, 30, 'body')) : 0,
      );
      const ax = cx - (r * 2.4 + 32 + sw) / 2 + r * 1.2;
      token(c, p, ax, at, r);
      const sx = ax + r * 1.2 + 32 + sw / 2;
      mid(c, score(p.score), sx, s.unit ? at - 18 : at, big, {
        align: 'center',
        color,
        width: room,
        least: 56,
      });
      if (s.unit)
        mid(c, s.unit, sx, at - 18 + capHeight(big) / 2 + 32, 30, {
          align: 'center',
          face: 'body',
          color: MUTED,
          width: room,
        });
      mid(c, p.name, cx, at + r + 62, 46, {
        align: 'center',
        face: 'body',
        color,
        width: w - 40,
        least: 34,
      });
    } else {
      const ar = Math.min(84, (h - 110) / 2);
      const at = cy - 36;
      token(c, p, cx, at, ar);
      mid(c, p.name, cx, at + ar + 58, 48, {
        align: 'center',
        face: 'body',
        color,
        width: w - 40,
        least: 34,
      });
    }
  });
  mid(c, s.coop ? '&' : 'vs', W / 2, cy - 36, 40, { align: 'center', face: 'body', color: FAINT });
}

function standings(c: Canvas, s: MatchSummary, all: Player[], icon: Icon) {
  const said = footnote(s, false);
  header(c, s, said, icon);
  const top = 214;
  const inset = all.length > 3 ? E : 200;
  rows(
    c,
    s,
    all,
    { x: inset, y: top, w: W - inset * 2, h: (said ? H - 88 : H - 44) - top },
    all.length > 3 ? 140 : 108,
  );
}

/** Before anyone has moved: the game's icon and who is asking. */
function welcome(c: Canvas, s: MatchSummary, all: Player[], icon: Icon, host?: Player) {
  const side = 340;
  const ix = W - 100 - side;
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
  const x = E + 16;
  const w = ix - 70 - x;
  const size = fit(s.game, w, 92, 68);
  const lines = wrap(s.game, w, size, 2);
  const others = all.filter((p) => !p.open && p !== host);
  const more = others.length ? `with ${others.map((p) => p.name).join(', ')}` : '';
  const block = lines.length * size * 1.06 + 36 + 88 + (more ? 64 : 0);
  let y = Math.max(BADGE_CORNER.h + 8, (H - block) / 2);
  for (const l of lines) {
    text(c, l, x, y + capHeight(size), { size, color: INK });
    y += size * 1.06;
  }
  y += 36;
  const words =
    s.phase === 'invite' || s.phase === 'ended' ? status(s) : (s.note ?? 'About to start');
  if (host) token(c, host, x + 44, y + 44, 44, false);
  const tx = host ? x + 112 : x;
  mid(c, words, tx, y + 44, 44, { face: 'body', color: host ? INK : MUTED, width: x + w - tx });
  if (more) mid(c, more, x, y + 88 + 50, 34, { face: 'body', color: MUTED, width: w });
}

function layoutOf(s: MatchSummary, sketch: Board | null) {
  const n = s.players.length;
  if (sketch) {
    const wide = isView(sketch) ? sketch.wide : sketch.cols / sketch.rows >= 2;
    return wide && n <= MOST_ACROSS ? 'wide' : 'board';
  }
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
  sketch: Board | null,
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
  /** The pictures a mini view names. */
  images?: ReadonlyMap<string, MarkImage>;
}

/** A PNG of where a table stands. `icon` is the game's, on white and `ICON_SIDE` pixels square. */
export function drawSummary(
  given: MatchSummary,
  sketch: Board | null,
  icon: Uint8Array | null,
  {
    faces = [],
    host = given.players.findIndex((p) => !p.open && p.name === given.host),
    images = new Map(),
  }: Cast = {},
): Buffer {
  const s = legible(given);
  const c = new Canvas(W, H, PAPER);
  const shown = sketch && pictured(c, sketch, s, images);
  const sides = shown && sketch && isView(sketch) ? sketch.sides : undefined;
  const all: Player[] = s.players.map((p, i) => ({
    ...p,
    seat: i,
    called: given.players[i].name,
    face: faces[i] ?? null,
    side: sides?.[i]
      ? (x, y, side) =>
          drawMarks(
            c,
            previewSide(sketch as MiniPreview, i, side / 1.5),
            x,
            y,
            side,
            side,
            1.5,
            images,
          )
      : undefined,
  }));

  switch (layoutOf(s, shown ? sketch : null)) {
    case 'wide':
      withWideBoard(c, s, all, shown!, icon);
      break;
    case 'board':
      withBoard(c, s, all, shown!, icon);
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
  label(c, 'Global leaderboard', HOLD, true, x, 194, w, 56);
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
    label(c, call, e.placed ? HOLD : INK, !!e.placed, x, y, w, 54);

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
    const tw = label(c, call, INK, !!e.placed, -W, -200, room - 20, 54);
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

/** Who stands for one side under a widget's board. */
export interface WidgetFace {
  name: string;
  seat: number;
  /** Their profile picture, `PIXELS_SIDE` pixels square. */
  face: Uint8Array | null;
  open?: boolean;
}

/** A PNG of a player's avatar alone, over nothing, ringed in their seat's color. */
export function drawFace({ name, seat: n, face, open }: WidgetFace, side: number): Buffer {
  return cutout(side, (c) => {
    const at = c.width / 2;
    const r = at - 4;
    if (open) {
      c.fill(circle(at, at, r), PAPER);
      token(c, { name, called: name, seat: n, face: null, open: true }, at, at, r);
      return;
    }
    const w = r * 0.08;
    c.inked(circle(at, at, r), seat(n), INK, w);
    if (face) {
      const inner = Math.floor(r - w - r * 0.16);
      c.fill(circle(at, at, inner + w * 0.6), INK);
      c.paste(
        scaled(face, PIXELS_SIDE, inner * 2),
        inner * 2,
        at - inner,
        at - inner,
        circle(at, at, inner),
      );
      return;
    }
    const letter = drawableText(initial(name)) || drawableText(initial(drawableText(name) ?? ''));
    if (letter && letter !== '?') {
      mid(c, letter, at, at, r * 1.15, { align: 'center', width: r * 1.4 });
      return;
    }
    c.fill(circle(at, at - r * 0.22, r * 0.24), INK);
    c.fill(rect(at - r * 0.42, at + r * 0.12, r * 0.84, r * 0.36, r * 0.18), INK);
  });
}

/** What a widget shows of a match it has no board for. */
export interface Glance {
  game: string;
  /** Whose turn it is, or how it ended. */
  said: string;
  /** Fills the label with yellow, as when the player is up or has won. */
  lit: boolean;
  /** What a tap does. */
  hint: string;
}

/** A square PNG of a game's art and where its match stands, for a widget. */
export function drawGlance(g: Glance, icon: Uint8Array | null): Buffer {
  const S = 720;
  const c = new Canvas(S, S, PAPER);
  const box = 320;
  const x = (S - box) / 2;
  const y = 56;
  c.inked(rect(x, y, box, box, 56), PAPER, INK, 8, 14);
  if (icon) c.paste(icon, ICON_SIDE, x + (box - ICON_SIDE) / 2, y + (box - ICON_SIDE) / 2);
  else {
    const cx = S / 2;
    const cy = y + box / 2;
    c.inked(rect(cx - 10, cy - 104, 122, 122, 26), FAINT, INK, 7, 8);
    for (const [n, px, py, r] of [
      [0, cx - 48, cy + 10, 58],
      [1, cx + 50, cy + 58, 48],
    ]) {
      c.inked(circle(px, py, r), seat(n), INK, r * 0.13, r * 0.1);
      c.fill(emblem(n, px, py, r * 0.4), INK);
    }
  }
  const room = S - 96;
  mid(c, drawableText(g.game) || 'Zolvery', S / 2, 462, 64, {
    align: 'center',
    width: room,
    least: 40,
  });
  const said = drawableText(g.said) || 'In play';
  const h = 80;
  const pad = h * 0.42;
  const size = fit(said, room - pad * 2, h * 0.52, h * 0.36);
  const w = Math.min(room, measure(said, size) + pad * 2);
  label(c, said, g.lit ? HOLD : PAPER, false, (S - w) / 2, 566, room, h);
  mid(c, g.hint, S / 2, 668, 32, { align: 'center', face: 'body', color: MUTED, width: room });
  return c.png();
}
