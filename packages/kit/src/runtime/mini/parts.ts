// How each kind of part measures itself and is drawn.
import type { Scene, SceneShape, Seat } from '../../api';
import type { MiniMark, MiniPaint } from '../../mini';
import { sceneMarks } from '../../play/outline';
import { lookOf, PAINTS } from '../../play/scene';
import type { Accent } from '../../ui/pieces';
import type { ArtTone, MiniShown, Words } from './check';
import {
  type Cell,
  type Choice,
  EDGE,
  type Face,
  INNER,
  MINI_LIMITS,
  type Part,
  PER_PILE,
  type Piece,
  SPAN,
  type Stat,
} from './check';
import { spoken, type Teller } from './describe';
import {
  accentOf,
  artColor,
  BAD,
  centered,
  FAINT,
  fit,
  HOLD,
  INK,
  inkOn,
  inset,
  LAST,
  MUTED,
  measure,
  mix,
  PAPER,
  type Pen,
  RED,
  type Rect,
  RULE,
  SOFT,
  seatColor,
  tintColor,
  toneColor,
  wrap,
} from './paint';
import {
  atHand,
  CONTROL,
  enterLabel,
  groupsOf,
  jumpOf,
  MENU_ID,
  type MiniHeld,
  orderOf,
  type Reach,
  rangeOf,
  STEPS,
  toolOf,
} from './select';

export interface Area {
  r: Rect;
  label: string;
  cell?: number;
  open?: true;
  again?: true;
  action?: string;
  pick?: true;
  round?: true;
  main?: true;
  /** Left out when stepping through areas one by one. */
  aside?: true;
  /** Gives way first when there are too many labels. */
  minor?: true;
}

export interface Ctx {
  pen: Pen;
  shown: MiniShown;
  held: MiniHeld;
  reach: Reach;
  areas: Area[];
  me: Seat;
  seats: number;
  watch: boolean;
  /** Whether anything can be done now. */
  acting: boolean;
  accent?: Accent;
  name: (seat: Seat) => string;
  tell: Teller;
  /** Draws the mark that stands for a seat. */
  who: (seat: Seat, x: number, y: number, size: number, dim?: boolean) => void;
  /** Notes that a tap area came out smaller than it should. */
  tight: (why: string) => void;
  /** The width parts are laid out in. */
  width: number;
  /** The part as it was before the move, whose shape a passing moment keeps. */
  was?: { p: Part; columns?: boolean };
  /** Drawn alone for a link preview: no panels, larger, and in the preview's colors. */
  alone?: boolean;
}

export interface Laid {
  /** Height at width `w` when squeezed, when comfortable, and at most. */
  size(w: number): [least: number, want: number, most: number];
  /** How eagerly it takes spare room. */
  grow: number;
  draw(r: Rect): void;
  /** The width it would like beside another part. */
  narrow?: number;
}

type Of<K extends Part['kind']> = Extract<Part, { kind: K }>;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const leastOf = (c: Ctx) => (c.watch ? MINI_LIMITS.watchLeast : MINI_LIMITS.least);

/** Adds the area for target `t`. */
function area(c: Ctx, t: number, r: Rect, o: Partial<Area> & { quiet?: boolean } = {}) {
  const { quiet, minor, ...more } = o;
  const live = c.reach.open.has(t) || c.reach.live.has(t);
  if (quiet && !live) return;
  const label = c.tell.say(t);
  if (c.reach.open.has(t)) c.areas.push({ r, label, open: true, ...more });
  else if (c.reach.live.has(t)) c.areas.push({ r, label, cell: t, ...more });
  else c.areas.push(minor ? { r, label, minor } : { r, label });
}

const uses = (c: Ctx, i: number) => {
  for (const t of c.reach.used) if (Math.floor(t / SPAN) === i) return true;
  return false;
};

export function button(
  c: Ctx,
  r: Rect,
  label: string,
  o: {
    main?: boolean;
    on?: boolean;
    off?: boolean;
    mark?: MiniMark;
    art?: string;
    artTone?: ArtTone;
    value?: string;
    sub?: string;
    seat?: Seat;
    left?: boolean;
  } = {},
) {
  const { pen } = c;
  const b = { ...r, h: r.h - 2 };
  const round = Math.min(11, b.h * 0.3);
  const fill = o.off ? '#f6f6f8' : o.on ? HOLD : o.main ? INK : PAPER;
  const ink = o.off ? FAINT : inkOn(fill);
  if (o.off) pen.box(b, fill, round, RULE, 1.5);
  else pen.raised(b, fill, round, 2, 2.5);
  const cy = b.y + b.h / 2;
  const size = c.watch ? 13 : 15;
  let icon = o.mark || o.art || o.seat !== undefined ? Math.min(20, b.h * 0.5) : 0;
  // A watch squeezes the edges and the icon before it cuts a label off.
  const snug = c.watch && !o.value && measure(label, 11) > b.w - 12 - (icon ? icon + 6 : 0);
  const edge = c.watch ? (snug || b.w < 56 ? 4 : 6) : 10;
  let left = b.x + edge;
  let right = b.x + b.w - edge;
  if (snug && icon) icon = Math.min(icon, 11);
  let vw = 0;
  if (o.value) {
    vw = Math.min(measure(o.value, size), b.w * 0.4);
    pen.text(o.value, right, cy, size, { fill: ink, align: 'right', width: vw + 1 });
    right -= vw + 6;
  }
  const drawIcon = (x: number) => {
    if (o.seat !== undefined) c.who(o.seat, x, cy, icon * 1.2, o.off);
    else if (
      !pen.drawn(o.art, x, cy, icon * 1.2, PAPER, {
        tone: o.artTone,
        dim: o.off,
        dark: fill === INK,
      }) &&
      o.mark
    )
      pen.mark(
        o.mark,
        x,
        cy,
        icon * 0.85,
        o.mark === 'heart' || o.mark === 'diamond' ? (o.off || o.main ? ink : '#d42a2a') : ink,
      );
  };
  const gap = icon ? icon + (snug ? 3 : 6) : 0;
  const room = right - left - gap;
  const sub = o.sub && b.h >= 40;
  const lines = !sub && b.h >= 44 && measure(label, 12) > room ? wrap(label, room, 12, 2) : [label];
  const least = snug ? 9.5 : 11;
  const fs = lines.length > 1 ? 12 : fit(label, room, size, least);
  const tw = Math.min(
    room,
    Math.max(...lines.map((l) => measure(l, fs)), sub ? measure(o.sub!, 12, 'body') : 0),
  );
  if (!o.left && !o.value) left = b.x + (b.w - tw - gap) / 2;
  if (icon) drawIcon(left + icon / 2);
  const align = o.left || o.value ? 'left' : 'center';
  const tx = align === 'left' ? left + gap : left + gap + tw / 2;
  const width = room + 1;
  if (sub) {
    pen.text(label, tx, cy - 8, fs, { fill: ink, align, width, least: 11 });
    pen.text(o.sub!, tx, cy + 9, 12, {
      fill: o.off ? FAINT : fill === INK ? '#d0d0d6' : MUTED,
      face: 'body',
      align,
      width,
      least: 10,
    });
  } else
    lines.forEach((l, i) => {
      pen.text(l, tx, cy + (i - (lines.length - 1) / 2) * 14, fs, {
        fill: ink,
        align,
        width,
        least,
      });
    });
}

/** Arrows and dots for paging. */
function pager(c: Ctx, r: Rect, i: number, page: number, pages: number) {
  const side = Math.min(44, r.w / 3);
  const cy = r.y + r.h / 2;
  const arrow = (x: number, k: 0 | 1, on: boolean) => {
    const b = { x, y: r.y, w: side, h: r.h };
    c.pen.box(inset(b, 2), on ? SOFT : undefined, 8);
    c.pen.mark(k ? 'right' : 'left', x + side / 2, cy, 13, on ? INK : RULE);
    if (on)
      c.areas.push({
        r: b,
        label: k ? 'Next page' : 'Previous page',
        cell: CONTROL.page + i * 2 + k,
        aside: true,
      });
  };
  arrow(r.x, 0, page > 0);
  arrow(r.x + r.w - side, 1, page < pages - 1);
  c.pen.text(`${page + 1} of ${pages}`, r.x + r.w / 2, cy, 12, { face: 'body', fill: MUTED });
}
const PAGER = 30;
const pageOf = (c: Ctx, p: Part, pages: number) => clamp(c.held.pages?.[p.id] ?? 0, 0, pages - 1);

/** Empty cells stay silent unless they can be tapped. */
const blank = (c: Cell | null) =>
  !(c?.piece || c?.card || c?.text || c?.label || c?.a11y || c?.count || c?.art);

function cellFill(
  cell: Cell | null,
  base: string,
  accent: Accent | undefined,
  held: boolean,
  dark = false,
  alone = false,
) {
  if (held) return HOLD;
  if (!cell) return base;
  if (cell.alert) return BAD;
  if (cell.won) return HOLD;
  if (cell.last) return alone ? mix(HOLD, PAPER, 0.7) : dark ? '#9fb5ee' : LAST;
  if (cell.tint !== undefined) return tintColor(cell.tint, accent);
  return base;
}

function cellBody(
  c: Ctx,
  cell: Cell | null,
  r: Rect,
  under: string,
  marked: boolean,
  held: boolean,
) {
  const { pen } = c;
  const s = Math.min(r.w, r.h);
  const x = r.x + r.w / 2;
  const y = r.y + r.h / 2;
  if (cell?.card) {
    const q = inset(r, Math.max(1.5, s * 0.04));
    const f = cell.card;
    const tone = cell.alert
      ? 'bad'
      : cell.won
        ? 'hold'
        : cell.last && f.tone === undefined
          ? c.alone
            ? 'hold'
            : 'accent'
          : (f.tone ?? cell.tint);
    const face = tone === undefined ? f : { ...f, tone: tone as Face['tone'] };
    pen.card(face, q, { on: held || !!f.on, dim: !!cell.faint || !!f.dim, flat: true });
    if (marked) pen.box(inset(q, 3), undefined, 5, HOLD, 3);
    if (cell.piece) pen.piece(cell.piece, x + r.w * 0.3, y + r.h * 0.3, s * 0.45);
    if (cell.count !== undefined && cell.count > 1) badge(pen, cell.count, x, y, s);
    return;
  }
  const ground =
    !!cell?.art &&
    pen.drawn(cell.art, x, y, s * 0.9, PAPER, {
      tone: cell.artTone,
      dim: cell.faint,
      dark: under === INK,
    });
  const pictured = ground && pen.pictured(cell?.art);
  const full = cell?.piece || cell?.text || pictured;
  if (marked) {
    if (full) pen.disc(x, y, s * 0.46, undefined, mix(INK, under, 0.55), Math.max(2, s * 0.08));
    else pen.disc(x, y, s * 0.14, mix(INK, under, 0.4));
  }
  if (!cell) return;
  const ink = cell.faint ? FAINT : inkOn(under);
  if (cell.text && pictured)
    // Written on the drawing, which leaves a light place for it in the middle.
    pen.text(cell.text, x, y, s * 0.4, {
      fill: cell.faint ? MUTED : INK,
      width: s * 0.7,
      least: 8,
    });
  else if (cell.text)
    pen.text(
      cell.text,
      x,
      y + (cell.note ? s * 0.08 : 0),
      s * (cell.text.length > 2 && r.w < s * 1.5 ? 0.36 : 0.52),
      {
        fill: ink,
        width: r.w - 4,
        least: 8,
      },
    );
  const tagged = !!cell.note && (pictured || pen.pictured(cell.piece?.art));
  if (cell.note && !tagged)
    pen.text(cell.note, r.x + s * 0.1, r.y + s * 0.2, Math.max(8, s * 0.24), {
      fill: cell.faint ? FAINT : under === INK ? PAPER : MUTED,
      face: 'body',
      align: 'left',
      width: r.w * 0.8,
      least: 7,
    });
  if (cell.piece) {
    const p: Piece =
      cell.faint && cell.piece.mark && cell.piece.seat === undefined
        ? { ...cell.piece, tone: 'light' }
        : cell.piece;
    // Smaller and flat over a drawing on the cell, so that its edge shows evenly around it.
    const k = (held ? 1.04 : 1) * (ground ? 0.72 : 1);
    pen.piece(p, x, y - (held && !ground ? s * 0.03 : 0), s * k, cell.span ?? 1, ground);
  }
  if (tagged && cell.note) {
    // On a tag of its own, so that it reads over the drawing.
    const fs = Math.max(9, s * 0.26);
    const w = Math.min(r.w - 4, measure(cell.note, fs, 'body') + 6);
    const q = { x: r.x + 2, y: r.y + 2, w, h: fs + 3 };
    pen.box(q, PAPER, q.h / 2, INK, 1);
    pen.text(cell.note, q.x + w / 2, q.y + q.h / 2, fs, {
      fill: INK,
      face: 'body',
      width: w - 2,
      least: 7,
    });
  }
  if (cell.count !== undefined && cell.count > 1) badge(pen, cell.count, x, y, s);
}

const badge = (pen: Pen, n: number, x: number, y: number, s: number) =>
  pen.badge(String(n), x, y, s);

// Grid

function grid(c: Ctx, p: Of<'grid'>, i: number): Laid {
  const n = p.cells.length;
  const cl = p.clues ?? {};
  const sideW = (l?: string[]) =>
    l ? clamp(Math.max(...l.map((t) => measure(t, 12))) + 8, 16, 70) : 0;
  const sideH = (l?: string[]) =>
    l ? clamp(Math.max(...l.map((t) => t.split(' ').length)) * 13 + 6, 18, 60) : 0;
  const [L, R, T, B] = [sideW(cl.left), sideW(cl.right), sideH(cl.top), sideH(cl.bottom)];
  const live = uses(c, i);
  // Where a whole column is one target, only its width matters.
  const tallOnly = live && (c.was ? !!c.was.columns : c.tell.columns(i).size > 0);
  const least = !live ? 14 : tallOnly ? leastOf(c) * 0.85 : leastOf(c);
  const top = c.watch ? 56 : c.alone ? 90 : 76;
  const ratio = p.wide ?? 1;
  const across = (w: number) => (w - L - R) / p.cols / ratio;
  const at = (w: number, s: number) => Math.min(s, across(w)) * p.rows + T + B;
  return {
    grow: 3,
    size: (w) => [at(w, least), at(w, live ? 48 : 36), at(w, top)],
    draw(r) {
      const { pen } = c;
      const s = Math.min(top, across(r.w), (r.h - T - B) / p.rows);
      const sw = s * ratio;
      if (live && Math.min(s, sw) < least - 0.5)
        c.tight(`Grid cells are ${Math.floor(Math.min(s, sw))} pt`);
      const all = centered(r, sw * p.cols + L + R, s * p.rows + T + B);
      const b = { x: all.x + L, y: all.y + T, w: sw * p.cols, h: s * p.rows };
      const accent = p.accent ?? c.accent;
      const shown = (k: number) => (p.flip ? n - 1 - k : k);
      const rectOf = (k: number, span = 1): Rect => ({
        x: b.x + (k % p.cols) * sw,
        y: b.y + Math.floor(k / p.cols) * s,
        w: sw,
        h: s * span,
      });
      const ruled = p.look === 'framed' || p.look === 'checkered';
      const gaps = p.cells.some((x) => x?.off);
      const framed = !!c.alone && !gaps && !p.clues && !p.cells.some((x) => x?.card);
      if (framed) {
        // The frame of every board on a link preview.
        const rim = inset(b, -clamp(s * 0.22, 9, 14));
        pen.raised(rim, p.look === 'holes' ? RULE : SOFT, clamp(s * 0.35, 10, 17), 3, 5);
      }
      if (p.look === 'holes' && !framed) pen.box(b, RULE, 8);
      else if (ruled && !gaps) pen.box(framed ? inset(b, -1.5) : b, INK, 4);
      const fills: string[] = [];
      for (let k = 0; k < n; k++) {
        const j = shown(k);
        const cell = p.cells[j];
        if (cell?.off) continue;
        const row = Math.floor(k / p.cols);
        const col = k % p.cols;
        const dark = p.look === 'checkered' && (p.rows - 1 - row + col) % 2 === 0;
        const base = dark ? (accent ? mix(accentOf(accent), INK, 0.85) : '#c9cfdc') : PAPER;
        const held = c.reach.held.has(i * SPAN + j);
        const fill = cellFill(cell, base, accent, held, dark, c.alone);
        fills[k] = fill;
        const q = rectOf(k, cell?.span);
        const w = clamp(s * 0.04, 1.2, 2);
        if (p.look === 'holes') pen.box(inset(q, s * 0.05), fill, s, INK, framed ? w * 1.4 : w);
        else if (ruled) {
          if (gaps) pen.box(q, INK);
          const e = p.look === 'framed' ? (p.regions ? 0.5 : 0.75) : 0;
          if (p.regions) pen.box(inset(q, 0), '#b9b9c0');
          pen.box(inset(q, e), fill);
        } else if (!cell?.card)
          pen.box(
            inset(q, s * 0.04),
            fill,
            s * 0.14,
            cell?.last || cell?.won || held || framed ? INK : c.alone ? '#9a9aa3' : '#55555c',
            framed ? w * 1.4 : w,
          );
      }
      if (p.regions) {
        const g = (k: number) => p.regions![shown(k)];
        const w = clamp(s * 0.07, 2, 3);
        for (let k = 0; k < n; k++) {
          const q = rectOf(k);
          if (k % p.cols < p.cols - 1 && g(k) !== g(k + 1))
            pen.box({ x: q.x + sw - w / 2, y: q.y - w / 2, w, h: s + w }, INK);
          if (k + p.cols < n && g(k) !== g(k + p.cols))
            pen.box({ x: q.x - w / 2, y: q.y + s - w / 2, w: sw + w, h: w }, INK);
        }
      }
      if (ruled && !gaps) pen.box(b, undefined, 4, INK, 2.5);

      const clue = { fill: MUTED, face: 'body' as const, least: 8 };
      const order = (l: string[] | undefined) => (l && p.flip ? l.slice().reverse() : (l ?? []));
      order(cl.left).forEach((t, k) => {
        pen.text(t, b.x - 5, b.y + (k + 0.5) * s, 12, { ...clue, align: 'right', width: L - 5 });
      });
      order(cl.right).forEach((t, k) => {
        pen.text(t, b.x + b.w + 5, b.y + (k + 0.5) * s, 12, {
          ...clue,
          align: 'left',
          width: R - 5,
        });
      });
      const stack = (l: string[] | undefined, y0: number, h: number) =>
        order(l).forEach((t, k) => {
          const ws = t.split(' ');
          const step = Math.min(13, (h - 4) / ws.length);
          ws.forEach((wd, m) => {
            pen.text(wd, b.x + (k + 0.5) * sw, y0 + h / 2 + (m - (ws.length - 1) / 2) * step, 12, {
              ...clue,
              width: sw,
            });
          });
        });
      stack(cl.top, all.y, T);
      stack(cl.bottom, b.y + b.h, B);

      const deep = !!c.held.path?.length;
      // Cells of one column that make the same move share one area.
      const merged = deep ? new Map<number, number[]>() : c.tell.columns(i);
      const done = new Set<number[]>();
      for (let k = 0; k < n; k++) {
        const j = shown(k);
        const cell = p.cells[j];
        if (cell?.off) continue;
        const t = i * SPAN + j;
        const q = rectOf(k, cell?.span);
        const held = c.reach.held.has(t);
        cellBody(c, cell, q, fills[k], c.reach.next.has(t) && (deep || !!p.marks) && !held, held);
        const group = merged.get(j);
        if (group) {
          if (done.has(group)) continue;
          done.add(group);
          const rows = group.map((g) => Math.floor(shown(g) / p.cols));
          const a = Math.min(...rows);
          area(c, t, { x: q.x, y: b.y + a * s, w: sw, h: (Math.max(...rows) - a + 1) * s });
        } else area(c, t, q, { quiet: blank(cell), minor: true });
      }
    },
  };
}

// Track

function track(c: Ctx, p: Of<'track'>, i: number): Laid {
  const live = uses(c, i);
  const pts = [...p.at, ...p.bends];
  // The distance between neighbors sets how large a place is.
  let gap = Infinity;
  for (let a = 0; a < p.at.length; a++)
    for (let b = a + 1; b < p.at.length; b++) {
      const d = Math.hypot(p.at[a][0] - p.at[b][0], p.at[a][1] - p.at[b][1]);
      if (d > 0.05 && d < gap) gap = d;
    }
  const unit = Number.isFinite(gap) ? Math.min(gap, 1.5) : 1;
  const edges = [...c.reach.used].some((t) => t >= i * SPAN + EDGE && t < (i + 1) * SPAN);
  const LEAST = leastOf(c);
  const least = (live ? (edges ? LEAST * 1.4 : LEAST) : 12) / unit;
  const top = 64 / unit;
  const turn = (w: number, h: number) =>
    !p.upright &&
    Math.abs(p.width - p.height) > 0.5 &&
    Math.min(w / p.height, h / p.width) > Math.min(w / p.width, h / p.height) * 1.25;
  const dims = (w: number) => {
    // A long track stands up where lying down would make it too small.
    const t = !p.upright && !c.watch && p.width > p.height * 1.5 && w / p.width < least;
    return t ? ([p.height, p.width, true] as const) : ([p.width, p.height, false] as const);
  };
  return {
    grow: 3,
    size(w) {
      const [W, H] = dims(w);
      const k = w / W;
      return [Math.min(k, least) * H, Math.min(k, 44 / unit) * H, Math.min(k, top) * H];
    },
    draw(r) {
      const { pen } = c;
      const t = dims(r.w)[2] || (!c.watch && turn(r.w, r.h));
      const [W, H] = t ? [p.height, p.width] : [p.width, p.height];
      const k = Math.min(top, r.w / W, r.h / H);
      const s = k * unit;
      if (live && k * unit < least * unit - 0.5) c.tight(`Track places are ${Math.floor(s)} pt`);
      const b = centered(r, W * k, H * k);
      const at = pts.map(([x0, y0]) => {
        let [x, y] = p.flip ? [p.width - x0, p.height - y0] : [x0, y0];
        if (t) [x, y] = [p.height - y, x];
        return [b.x + x * k, b.y + y * k];
      });
      const accent = p.accent ?? c.accent;
      const deep = !!c.held.path?.length;
      p.links.forEach(([a, z], e) => {
        const id = i * SPAN + EDGE + e;
        const [x0, y0] = at[a];
        const [x1, y1] = at[z];
        const tone = p.drawn?.[e];
        const held = c.reach.held.has(id);
        const w = clamp(s * 0.12, 3, 7);
        if (held) pen.stroke([x0, y0, x1, y1], HOLD, w + 4);
        if (tone != null) {
          pen.stroke([x0, y0, x1, y1], INK, w + 2.5);
          if (tone !== 'dark') pen.stroke([x0, y0, x1, y1], toneColor(tone, accent), w - 0.5);
        } else
          pen.stroke(
            [x0, y0, x1, y1],
            p.drawn ? RULE : '#8a8a92',
            p.drawn ? 2.5 : Math.max(2, s * 0.07),
          );
        if (c.reach.live.has(id)) {
          const mx = (x0 + x1) / 2;
          const my = (y0 + y1) / 2;
          if ((deep || p.marks) && c.reach.next.has(id) && !p.drawn)
            pen.disc(mx, my, 5, HOLD, INK, 1.5);
          const len = Math.hypot(x1 - x0, y1 - y0);
          const thick = Math.max(LEAST, Math.min(s * 0.6, 40));
          const flat = Math.abs(x1 - x0) > Math.abs(y1 - y0);
          const long = Math.max(LEAST, len - thick * 0.6);
          const [w2, h2] = flat ? [long, thick] : [thick, long];
          area(c, id, { x: mx - w2 / 2, y: my - h2 / 2, w: w2, h: h2 });
        }
      });
      p.cells.forEach((cell, j) => {
        if (cell?.off) return;
        const id = i * SPAN + j;
        const [x, y] = at[j];
        const q = { x: x - s / 2, y: y - s / 2, w: s, h: s };
        const held = c.reach.held.has(id);
        const marked = c.reach.next.has(id) && (deep || p.marks) && !held;
        let fill = PAPER;
        if (cell?.card) cellBody(c, cell, q, fill, marked, held);
        else if (!cell?.bare && p.look === 'tiles') {
          fill = cellFill(cell, PAPER, accent, held, false, c.alone);
          const lit = marked && !cell?.piece;
          pen.box(
            inset(q, s * 0.04),
            lit ? mix(HOLD, PAPER, 0.55) : fill,
            s * 0.16,
            lit || held ? INK : c.alone ? '#9a9aa3' : '#55555c',
            lit ? 2.5 : clamp(s * 0.04, 1.2, 2),
          );
          cellBody(c, cell, q, fill, marked && !lit, held);
        } else {
          if (held) pen.disc(x, y, s * 0.5, HOLD, INK, 1.5);
          else if (cell?.last || cell?.won || cell?.tint !== undefined)
            pen.disc(x, y, s * 0.48, cellFill(cell, PAPER, accent, false, false, c.alone));
          if (!cell?.bare && p.look === 'dots' && !cell?.piece)
            pen.disc(x, y, Math.max(3.5, s * 0.13), INK);
          if (marked && !cell?.piece) pen.disc(x, y, s * 0.3, HOLD, INK, 2);
          cellBody(c, cell, q, fill, marked && !!cell?.piece, held);
        }
        const hit = Math.max(s, Math.min(LEAST + 8, 44));
        area(
          c,
          id,
          { x: x - hit / 2, y: y - hit / 2, w: hit, h: hit },
          { quiet: blank(cell), minor: true },
        );
      });
    },
  };
}

// Hand

/** What tells one card from another across a move. */
const faceKey = (f: Face) =>
  JSON.stringify([f.card, f.domino, f.label, f.mark, f.art, f.artTone, f.back]);

function hand(c: Ctx, now: Of<'hand'>, i: number): Laid {
  // Right after a move the cards that stay keep their places.
  const was = c.was?.p.kind === 'hand' ? (c.was.p as Of<'hand'>) : undefined;
  let kept: Map<number, number> | undefined;
  if (was && now.cards.length <= was.cards.length) {
    kept = new Map();
    let k = 0;
    for (const [j, f] of now.cards.entries()) {
      while (k < was.cards.length && faceKey(was.cards[k]) !== faceKey(f)) k++;
      if (k === was.cards.length) {
        kept = undefined;
        break;
      }
      kept.set(k++, j);
    }
  }
  const p = kept ? was! : now;
  const ratio = p.look === 'tiles' ? 1 : 1.4;
  // Dominoes and cards with words need more of their face showing.
  const wide = c.watch && p.cards.some((f) => f.domino || (!f.card && (f.label?.length ?? 0) > 3));
  const step = p.look === 'tiles' ? 34 : c.watch ? (wide ? 30 : 22) : 28;
  const big = c.watch ? 40 : 58;
  const lift = c.watch ? 3 : 6;
  const pad = lift + 3;
  const perRow = (w: number) => Math.max(1, Math.floor((w - 12) / step));
  const live = uses(c, i);
  const can = (k: number) => c.reach.used.has(i * SPAN + k);
  // A crowded hand on a watch shows only the cards that can be played.
  const all = p.cards.map((_, k) => k);
  const playable = all.filter(can);
  const few =
    c.watch &&
    p.cards.length > perRow(c.width) &&
    playable.length > 0 &&
    playable.length < all.length;
  const deck = few ? playable : all;
  const n = few ? deck.length : Math.max(1, p.most);
  const rowsFor = (w: number) => (n > perRow(w) && !c.watch ? 2 : 1);
  // On a watch the arrow that turns the page stands beside the cards.
  const arrow = 26;
  const capOf = (w: number, rows: number) =>
    c.watch && n > perRow(w) * rows ? perRow(w - arrow) * rows : perRow(w) * rows;
  const pagerH = (w: number, rows: number) => (!c.watch && n > capOf(w, rows) ? PAGER : 0);
  const cardH = (w: number, k: number, rows = rowsFor(w)) => {
    const per = Math.ceil(n / rows);
    return clamp(Math.min(k, (w - 4) / Math.min(per, 5)), 28, big) * ratio;
  };
  const height = (w: number, k: number, rows = rowsFor(w)) =>
    rows * (cardH(w, k, rows) + pad) + pagerH(w, rows);
  // A long hand on a watch takes a second row where there is room for one.
  const folds = (w: number) => c.watch && n > perRow(w);
  const tall = (w: number, k: number) => (folds(w) ? height(w, 32, 2) : height(w, k));
  return {
    grow: 1,
    size: (w) => [height(w, c.watch ? 28 : 34), tall(w, 50), tall(w, big)],
    draw(r) {
      let rows = rowsFor(r.w);
      if (rows === 2 && r.h < 2 * (40 + lift)) rows = 1;
      if (folds(r.w) && r.h >= 2 * (28 * ratio + pad) - 0.5) rows = 2;
      const cap = capOf(r.w, rows);
      const pages = Math.ceil(deck.length / cap);
      const paged = pages > 1;
      const h = r.h - (paged ? pagerH(r.w, rows) : 0);
      const rowH = h / rows;
      const ch = Math.min(rowH - pad, big * ratio);
      const cw = ch / ratio;
      if (live && cw < 24) c.tight(`Cards are ${Math.floor(cw)} pt wide`);
      // A watch starts on the first page with a card to play.
      const first = c.watch && paged ? deck.findIndex(can) : 0;
      const page = c.watch
        ? (Math.floor(Math.max(0, first) / cap) + (c.held.pages?.[p.id] ?? 0)) % pages
        : pageOf(c, p, pages);
      const from = page * cap;
      const shown = deck.slice(from, from + cap);
      const per = Math.ceil(Math.min(n, cap) / rows);
      const room = r.w - (paged && c.watch ? arrow : 0);
      // Few cards on a watch spread out as far as they need.
      const across = c.watch && rows === 1 && !paged ? Math.max(1, shown.length) : per;
      const adv = across > 1 ? Math.min(cw + 5, (room - cw) / (across - 1)) : 0;
      for (let row = 0; row < rows; row++) {
        const list = shown.slice(row * per, row * per + per);
        const total = cw + adv * (list.length - 1);
        const x0 = r.x + (room - total) / 2;
        const y0 = r.y + row * rowH + (rowH - ch - lift) / 2 + lift;
        list.forEach((at, k) => {
          const j = kept ? kept.get(at) : at;
          if (j === undefined) return;
          const f = now.cards[j];
          const t = i * SPAN + j;
          const on = c.reach.held.has(t) || !!f.on;
          const dim = f.dim || (live && c.acting && !c.reach.live.has(t) && !on);
          const q = { x: x0 + k * adv, y: y0 - (on ? lift : 0), w: cw, h: ch };
          const seen = k < list.length - 1 ? adv : cw;
          c.pen.card(f, q, { dim, on, seen });
          area(c, t, { x: q.x, y: y0 - lift, w: Math.min(seen, cw), h: ch + lift });
        });
      }
      if (paged && c.watch) {
        const b = { x: r.x + room + 2, y: r.y + lift, w: arrow - 2, h: r.h - pad };
        c.pen.box(b, SOFT, 8);
        c.pen.mark('right', b.x + b.w / 2, b.y + b.h / 2 - 6, 12, INK);
        c.pen.text(`${page + 1}/${pages}`, b.x + b.w / 2, b.y + b.h / 2 + 9, 10, {
          face: 'body',
          fill: MUTED,
          width: b.w,
          least: 8,
        });
        c.areas.push({
          r: b,
          label: `More cards, page ${page + 1} of ${pages}`,
          cell: CONTROL.cycle + i,
          aside: true,
        });
      } else if (paged)
        pager(c, { x: r.x, y: r.y + r.h - PAGER, w: r.w, h: PAGER }, i, page, pages);
    },
  };
}

// Stats

const statText = (s: Stat) =>
  (s.value ?? '') + (s.of !== undefined && s.value !== undefined ? `/${s.of}` : '');
const pipCount = (s: Stat) => s.pips?.length ?? clamp(Math.round(s.of ?? 0), 0, 20);

const statRow = (small: boolean) => (small ? 20 : 28);
/** How large a stat's drawing may grow into spare room. */
const statArt = (small: boolean) => (small ? 32 : 56);
const statInk = (s: Stat) => ({ tone: s.artTone ?? s.tone });

function statWidth(s: Stat, small: boolean, side = statRow(small)) {
  const lw = s.label ? measure(s.label, 12, 'body') + 6 : 0;
  const bare = !s.label && s.value === undefined && s.look === 'number';
  const iw = s.art ? side + (bare ? 0 : 6) : s.mark ? 20 : 0;
  if (s.look === 'pips') return lw + iw + pipCount(s) * (small ? 11 : 14);
  if (s.look === 'meter') return lw + iw + 70;
  return lw + iw + measure(statText(s), small ? 16 : 19);
}

function prize(c: Ctx, s: Stat, r: Rect) {
  const { pen } = c;
  const b = centered(r, Math.min(r.w, 84), Math.min(r.h, 72));
  const fill = s.tone !== undefined ? tintColor(s.tone, c.accent) : PAPER;
  pen.raised(b, fill, 12, 2, 2.5);
  const cx = b.x + b.w / 2;
  const lab = s.label && b.h >= 44;
  if (lab) pen.text(s.label!, cx, b.y + 13, 12, { face: 'body', fill: MUTED, width: b.w - 8 });
  const y = b.y + b.h / 2 + (lab ? 7 : 0);
  const v = statText(s);
  if (s.art && !v)
    pen.drawn(s.art, cx, y, Math.min(b.w - 12, b.h - (lab ? 26 : 12)), PAPER, statInk(s));
  else if (s.art) {
    const k = Math.min(b.h - (lab ? 26 : 12), b.w * 0.42);
    pen.drawn(s.art, b.x + 8 + k / 2, y, k, PAPER, statInk(s));
    const left = b.x + 12 + k;
    const room = b.x + b.w - 6 - left;
    pen.text(v, left + room / 2, y, 22, { width: room });
  } else if (s.mark && !v)
    pen.mark(
      s.mark,
      cx,
      y,
      b.h * 0.4,
      s.mark === 'heart' || s.mark === 'diamond' ? '#d42a2a' : INK,
    );
  else if (s.mark) {
    pen.mark(
      s.mark,
      cx - b.w * 0.2,
      y,
      16,
      s.mark === 'heart' || s.mark === 'diamond' ? '#d42a2a' : INK,
    );
    pen.text(v, cx + b.w * 0.12, y, 22, { width: b.w * 0.55 });
  } else pen.text(v, cx, y, Math.min(30, b.h * 0.45), { width: b.w - 10 });
  c.areas.push({ r: b, label: spoken(c.tell.stat(s)) });
}

function stat(c: Ctx, s: Stat, r: Rect, side: number) {
  if (s.look === 'prize') return prize(c, s, r);
  const { pen } = c;
  const cy = r.y + r.h / 2;
  const want = statWidth(s, c.watch, side);
  let x = r.x + Math.max(0, (r.w - want) / 2);
  const end = r.x + r.w;
  if (s.art) {
    pen.drawn(s.art, x + side / 2, cy, side, PAPER, statInk(s));
    x += side + 6;
  } else if (s.mark) {
    pen.mark(
      s.mark,
      x + 8,
      cy,
      14,
      s.tone !== undefined
        ? toneColor(s.tone, c.accent)
        : s.mark === 'heart' || s.mark === 'diamond'
          ? RED
          : INK,
    );
    x += 20;
  }
  if (s.label) {
    const lw = Math.min(measure(s.label, 12, 'body'), (end - x) * 0.6);
    pen.text(s.label, x, cy, 12, { face: 'body', fill: MUTED, align: 'left', width: lw + 1 });
    x += lw + 6;
  }
  const color = s.tone !== undefined ? toneColor(s.tone, c.accent) : INK;
  const room = Math.min(end, r.x + (r.w + want) / 2) - x;
  const said = statText(s);
  if (s.look === 'pips') {
    const n = pipCount(s);
    const w = room / Math.max(1, n);
    for (let k = 0; k < n; k++) {
      const t = s.pips ? s.pips[k] : k < (s.n ?? 0) ? (s.tone ?? 'dark') : null;
      pen.box(
        { x: x + k * w + 1, y: cy - 4, w: Math.max(2, w - 3), h: 8 },
        t == null ? RULE : toneColor(t, c.accent),
        4,
      );
    }
  } else if (s.look === 'meter') {
    const f = clamp((s.n ?? 0) / (s.of || 1), 0, 1);
    pen.box({ x, y: cy - 6, w: room, h: 12 }, SOFT, 6);
    if (f > 0) pen.box({ x, y: cy - 6, w: Math.max(12, room * f), h: 12 }, color, 6);
    pen.box({ x, y: cy - 6, w: room, h: 12 }, undefined, 6, INK, 1.5);
  } else pen.text(said, x, cy, c.watch ? 16 : 19, { align: 'left', width: end - x + 1 });
  c.areas.push({ r, label: spoken(c.tell.stat(s)) });
}

function stats(c: Ctx, p: Of<'stats'>): Laid {
  const tall = p.items.some((s) => s.look === 'prize');
  const h = tall ? (c.watch ? 44 : 64) : statRow(c.watch);
  const rows = (w: number) =>
    p.items.length > 1 &&
    p.items.reduce((a, s) => a + statWidth(s, c.watch) + 12, 0) > w * 1.15 &&
    !tall
      ? 2
      : 1;
  const drawn = tall ? 0 : p.items.filter((s) => s.art).length;
  /** The largest side drawings can have while the row still fits `w`. */
  const widest = (w: number) => {
    if (!drawn || rows(w) > 1) return h;
    const used = p.items.reduce((a, s) => a + statWidth(s, c.watch) + 16, 0);
    return clamp(h + (w - used) / drawn, h, statArt(c.watch));
  };
  return {
    grow: drawn ? 1 : 0,
    size: (w) => {
      const n = rows(w);
      return [h * n, h * n, widest(w) * n];
    },
    draw(r) {
      const n = rows(r.w);
      // In steps, so that the same few sizes come back from turn to turn.
      const side = Math.floor(Math.min(r.h / n, widest(r.w)) / 4) * 4;
      const per = Math.ceil(p.items.length / n);
      for (let k = 0; k < n; k++) {
        const list = p.items.slice(k * per, k * per + per);
        const ws = list.map((s) => (tall ? 90 : statWidth(s, c.watch, side) + 16));
        const sum = ws.reduce((a, b) => a + b, 0);
        const scale = Math.min(1, r.w / sum);
        const spare = Math.max(0, r.w - sum) / Math.max(1, list.length);
        let x = r.x;
        list.forEach((s, j) => {
          const w = ws[j] * scale + Math.min(spare, 40);
          if (j === 0) x += Math.max(0, spare - 40) * list.length * 0.5;
          stat(c, s, { x: x + 4, y: r.y + (k * r.h) / n, w: w - 8, h: r.h / n }, side);
          x += w;
        });
      }
    },
  };
}

// Table

function table(c: Ctx, p: Of<'table'>, i: number): Laid {
  const ratio = 1.4;
  const big = c.watch ? 44 : c.alone ? 84 : 64;
  const live = uses(c, i);
  const pad = c.watch ? 6 : c.alone ? 4 : 10;
  const panel = (r: Rect) => {
    if (!c.alone) c.pen.box(r, SOFT, c.watch ? 10 : 14);
  };
  const seatDot = c.watch ? 12 : c.alone ? 20 : 16;
  const space = c.alone ? 16 : 8;

  if (p.trick) {
    const trick = p.trick;
    const rel = (s: Seat) => (s - c.me + c.seats) % c.seats;
    const cross = c.seats >= 3 && c.seats <= 4 && !c.watch;
    const below = cross || c.watch ? 0 : seatDot + 4;
    return {
      grow: 2,
      size: (w) => {
        const k = cross ? (p.center ? 2.8 : 2.3) : 1;
        const h = (cw: number) => Math.min(cw, w / (c.seats + 1)) * ratio * k + pad * 2 + below;
        return [h(c.watch ? 24 : 34), h(52), h(big)];
      },
      draw(r) {
        panel(r);
        const b = inset(r, pad);
        const slots = Math.max(2, c.seats) + (p.center ? 1 : 0);
        const put = (s: Seat, f: Face | undefined, q: Rect, dot: [number, number]) => {
          if (f) c.pen.card(f, q, { on: p.winner === s });
          else c.pen.slot(q);
          c.who(s, dot[0], dot[1], seatDot * 1.25);
          c.areas.push({ r: q, label: spoken(c.tell.play(p, s)) });
        };
        // Of several cards from one seat, the latest shows.
        const of = (s: Seat) => trick.findLast((t) => t.seat === s)?.card;
        if (c.alone) {
          // Cards keep clear of one another, each with its seat's mark on a corner.
          const gap = 14;
          const [cols, rows] = cross
            ? [3, c.seats === 4 ? 2.1 : 1.8]
            : [Math.ceil(slots / Math.ceil(slots / 4)), Math.ceil(slots / 4)];
          const cw = Math.min(
            big,
            (b.w - gap * (cols - 1) - seatDot) / cols,
            (b.h - gap * (rows - 1) - seatDot / 2) / rows / ratio,
          );
          const ch = cw * ratio;
          const [W, H] = [cw * cols + gap * (cols - 1), ch * rows + gap * (rows - 1)];
          const x0 = b.x + (b.w - W) / 2;
          const y0 = b.y + (b.h - H) / 2;
          const [dx, dy] = [W - cw, H - ch];
          const at = (k: number): [number, number] => {
            if (cross)
              return (
                c.seats === 4
                  ? [
                      [dx / 2, dy],
                      [0, dy / 2],
                      [dx / 2, 0],
                      [dx, dy / 2],
                    ]
                  : [
                      [dx / 2, dy],
                      [0, 0],
                      [dx, 0],
                    ]
              )[k] as [number, number];
            const row = Math.floor(k / cols);
            const inRow = Math.min(cols, slots - row * cols);
            return [((cols - inRow) / 2 + (k % cols)) * (cw + gap), row * (ch + gap)];
          };
          for (let s = 0; s < c.seats; s++) {
            const [x, y] = at(s);
            const q = { x: x0 + x, y: y0 + y, w: cw, h: ch };
            put(s, of(s), q, [q.x + cw - 2, q.y + ch - 2]);
          }
          return;
        }
        if (cross) {
          // With a prize in a corner, the side cards leave it room.
          const ch = Math.min(b.h / (p.center ? 2.8 : 2.3), big * ratio);
          const cw = ch / ratio;
          const cx = b.x + b.w / 2;
          const cy = b.y + b.h / 2;
          const dx = Math.min(b.w / 2 - cw / 2 - seatDot - 4, cw * 1.7);
          const spots: [number, number][] =
            c.seats === 4
              ? [
                  [cx, b.y + b.h - ch / 2],
                  [cx - dx, cy],
                  [cx, b.y + ch / 2],
                  [cx + dx, cy],
                ]
              : [
                  [cx, b.y + b.h - ch / 2],
                  [cx - dx, b.y + ch * 0.75],
                  [cx + dx, b.y + ch * 0.75],
                ];
          if (p.center) {
            // The middle is taken, so the prize takes a free corner.
            const top = c.seats === 4;
            const room =
              (top ? spots[1][1] - ch / 2 - b.y : b.y + b.h - (spots[1][1] + ch / 2)) - 6;
            const pw = Math.min(84, cx - cw / 2 - b.x - 6);
            const ph = Math.min(64, room);
            prize(c, p.center, { x: b.x, y: top ? b.y : b.y + b.h - ph, w: pw, h: ph });
          }
          spots.forEach(([x, y], k) => {
            const s = (c.me + k) % c.seats;
            const side = k === 1 ? -1 : 1;
            put(s, of(s), { x: x - cw / 2, y: y - ch / 2, w: cw, h: ch }, [
              x + side * (cw / 2 + seatDot * 0.7),
              y + ch * 0.25,
            ]);
          });
          return;
        }
        const ch = Math.min(
          b.h - below,
          ((b.w - (below ? 8 : 14) * (slots - 1)) / slots) * ratio,
          big * ratio,
        );
        const cw = ch / ratio;
        const gap = Math.min(28, (b.w - cw * slots) / Math.max(1, slots - 1));
        const x0 = b.x + (b.w - cw * slots - gap * (slots - 1)) / 2;
        const y0 = b.y + (b.h - ch - below) / 2;
        // Opponents first, then the player, with the prize between.
        const order: (Seat | null)[] = Array.from(
          { length: c.seats },
          (_, k) => (c.me + 1 + k) % c.seats,
        ).sort((a, z) => (rel(a) || 99) - (rel(z) || 99));
        if (p.center) order.splice(Math.ceil(order.length / 2), 0, null);
        order.forEach((s, k) => {
          const q = { x: x0 + k * (cw + gap), y: y0, w: cw, h: ch };
          if (s === null) prize(c, p.center!, { x: q.x - 4, y: q.y, w: cw + 8, h: ch });
          else
            put(
              s,
              of(s),
              q,
              below ? [q.x + cw / 2, y0 + ch + seatDot / 2 + 5] : [q.x + cw + 6, y0 + ch - 6],
            );
        });
      },
    };
  }

  const n = Math.max(1, p.most);
  const labels = p.piles.some((q) => q.label);
  const dots = p.piles.some((q) => q.seat !== undefined);
  // A seat's mark sits beside the label when there is one.
  const under = labels || dots ? (c.watch ? 16 : c.alone ? 28 : 20) : 0;
  const least = live ? (c.watch ? 26 : 32) : 22;

  const one = (
    f: Face | null | undefined,
    q: Rect,
    t: number,
    o: { dim?: boolean; won?: boolean; seen?: number; top?: number } = {},
  ) => {
    const held = c.reach.held.has(t);
    const can = c.reach.live.has(t);
    const marked = can && c.reach.next.has(t) && !!c.held.path?.length;
    if (f) {
      if (marked) c.pen.box(inset(q, -3), HOLD, 10, INK, 1.5);
      if (can && !marked && c.reach.next.has(t) && !c.held.path?.length)
        c.pen.box(inset(q, -4), HOLD, 10, INK, 1.5);
      c.pen.card(f, q, {
        on: held || o.won || f.on,
        dim: o.dim || f.dim || (live && c.acting && !can && !held && c.reach.used.has(t)),
        seen: o.seen,
        top: o.top,
      });
    } else c.pen.slot(q, can && (marked || !c.held.path?.length));
    area(c, t, { ...q, w: Math.min(q.w, o.seen ?? q.w) }, { quiet: !can && !f });
  };

  if (p.look === 'rows' && c.alone) {
    const side = dots ? 36 : 0;
    const deep = Math.max(1, p.deep);
    const gap = 14;
    return {
      grow: 2,
      size: (w) => [0, w, w],
      draw(r) {
        const room = r.w - side;
        const cw = Math.min(
          72,
          (room - 10 * (Math.min(deep, 6) - 1)) / Math.min(deep, 6),
          (r.h - gap * (n - 1)) / n / ratio,
        );
        const ch = cw * ratio;
        const adv = Math.min(cw + 10, (room - cw) / Math.max(1, deep - 1));
        p.piles.forEach((q, k) => {
          const y = r.y + k * (ch + gap);
          if (q.seat !== undefined) c.who(q.seat, r.x + 12, y + ch / 2, 25);
          const cards = q.cards ?? (q.card ? [q.card] : []);
          cards.forEach((f, m) => {
            const seen = m < cards.length - 1 ? adv : cw;
            c.pen.card(f, { x: r.x + side + m * adv, y, w: cw, h: ch }, { seen });
          });
        });
      },
    };
  }

  if (p.look === 'rows') {
    const side = 64;
    const deep = Math.max(1, p.deep);
    const h = (w: number, cw: number) =>
      n * (Math.min(cw, (w - side) / Math.min(deep, 6)) * ratio + 6);
    return {
      grow: 2,
      size: (w) => [Math.min(h(w, least), c.watch ? 90 : 200), h(w, 40), h(w, 52)],
      draw(r) {
        const fitRows = Math.max(1, Math.floor(r.h / (least * ratio + 4)));
        const pages =
          n > fitRows
            ? Math.ceil(n / Math.max(1, Math.floor((r.h - PAGER) / (least * ratio + 4))))
            : 1;
        const per = Math.ceil(n / pages);
        const page = pageOf(c, p, pages);
        const rowH = (r.h - (pages > 1 ? PAGER : 0)) / per;
        const ch = Math.min(rowH - 6, 52 * ratio);
        const cw = ch / ratio;
        p.piles.slice(page * per, page * per + per).forEach((q, k) => {
          const j = page * per + k;
          const t = i * SPAN + j;
          const y = r.y + k * rowH;
          const row = { x: r.x, y: y + 1, w: r.w, h: rowH - 2 };
          const can = c.reach.live.has(t);
          const held = c.reach.held.has(t);
          c.pen.box(row, held ? HOLD : SOFT, 10, can ? INK : undefined, 2);
          area(c, t, row);
          const cy = y + rowH / 2;
          let x = r.x + 8;
          if (q.seat !== undefined) {
            c.who(q.seat, x + 8, cy, 20);
            x += 20;
          }
          const head = q.value ?? q.label ?? '';
          if (head) {
            c.pen.text(head, x, q.value && q.label ? cy - 7 : cy, q.value ? 18 : 13, {
              align: 'left',
              width: side - (x - r.x),
            });
            if (q.value && q.label)
              c.pen.text(q.label, x, cy + 10, 11, {
                face: 'body',
                fill: MUTED,
                align: 'left',
                width: side - (x - r.x),
              });
          }
          const x0 = r.x + (head || q.seat !== undefined ? side + 8 : 8);
          const room = r.x + r.w - 8 - x0;
          const adv = Math.min(cw + 4, (room - cw) / Math.max(1, deep - 1));
          const cards = q.cards ?? (q.card ? [q.card] : []);
          cards.forEach((f, m) => {
            const inner = i * SPAN + INNER + j * PER_PILE + m;
            const box = { x: x0 + m * adv, y: cy - ch / 2 - 1, w: cw, h: ch };
            const seen = m < cards.length - 1 ? adv : cw;
            if (q.cards && c.reach.used.has(inner)) one(f, box, inner, { seen, dim: q.dim });
            else c.pen.card(f, box, { seen, dim: q.dim || f.dim });
          });
        });
        if (pages > 1) pager(c, { x: r.x, y: r.y + r.h - PAGER, w: r.w, h: PAGER }, i, page, pages);
      },
    };
  }

  const fan = p.piles.some((q) => q.fan);
  const peek = c.alone ? 0.4 : 0.28;
  const extra = fan ? Math.max(0, p.deep - 1) * peek : 0;
  const tallK = ratio * (1 + extra);
  const colsFor = (w: number, h = Infinity) => {
    if (c.alone ? n <= 3 : p.look === 'row' || fan) return n;
    let best = n;
    let score = 0;
    for (let rows = 1; rows <= Math.min(n, 5); rows++) {
      const cols = Math.ceil(n / rows);
      const cw = Math.min(big, (w - pad * 2) / cols - space, (h / rows - under - space) / tallK);
      if (cw > score + 2) [best, score] = [cols, cw];
    }
    return best;
  };
  const height = (w: number, cw: number) => {
    const cols =
      p.look === 'row' || fan ? n : Math.min(n, Math.max(1, Math.floor((w - pad * 2) / (cw + 8))));
    const rows = Math.ceil(n / cols);
    const real = Math.min(cw, (w - pad * 2) / cols - 8);
    return rows * (real * tallK + under + 8) + pad * 2 - 8;
  };
  return {
    grow: 2,
    size: (w) => [height(w, least), height(w, 48), height(w, big)],
    draw(r) {
      panel(r);
      const b = inset(r, pad);
      const cols = colsFor(r.w, b.h + space);
      const rows = Math.ceil(n / cols);
      let cellW = b.w / cols;
      let cellH = (b.h + space) / rows;
      const cw = Math.min(big, cellW - (cols > 6 ? 4 : space), (cellH - under - space) / tallK);
      if (c.alone) {
        // Cards keep together in the middle.
        cellW = cw + space;
        cellH = cw * tallK + under + space;
        b.y += (b.h + space - cellH * rows) / 2;
      }
      if (live && cw < 24) c.tight(`Cards on the table are ${Math.floor(cw)} pt wide`);
      const ch = cw * ratio;
      const blockH = ch * (1 + extra) + under;
      p.piles.forEach((q, j) => {
        const row = Math.floor(j / cols);
        const inRow = Math.min(cols, p.piles.length - row * cols);
        const x = b.x + (b.w - inRow * cellW) / 2 + (j % cols) * cellW + (cellW - cw) / 2;
        const y = b.y + row * cellH + (cellH - space - blockH) / 2;
        const t = i * SPAN + j;
        const box = { x, y, w: cw, h: ch };
        if (q.cards?.length) {
          const step = Math.min(ch * peek, (ch * extra) / Math.max(1, q.cards.length - 1));
          q.cards.forEach((f, m) => {
            const inner = i * SPAN + INNER + j * PER_PILE + m;
            const at = { ...box, y: y + m * step };
            const last = m === q.cards!.length - 1;
            if (c.reach.used.has(inner)) {
              const before = c.areas.length;
              one(f, at, inner, { dim: q.dim, top: last ? undefined : step });
              if (!last && c.areas[before]) c.areas[before].r = { ...at, h: step };
            } else if (last) one(f, at, t, { dim: q.dim, won: q.won });
            else c.pen.card(f, at, { dim: q.dim || f.dim, top: step });
          });
        } else {
          if (q.count && q.count > 1 && q.card)
            c.pen.box({ ...box, x: x + 3, y: y + 4 }, RULE, 8, INK, 1.5);
          one(q.card, box, t, { dim: q.dim, won: q.won });
        }
        const badge = q.value ?? (q.count !== undefined ? String(q.count) : '');
        if (badge) {
          const w = Math.max(20, measure(badge, 12) + 10);
          c.pen.box({ x: x + cw - w + 5, y: y + ch - 16, w, h: 20 }, INK, 10, PAPER, 1.5);
          c.pen.text(badge, x + cw - w / 2 + 5, y + ch - 6, 12, { fill: PAPER });
        }
        const ly = y + ch * (1 + extra) + under / 2 + 3;
        const cx = x + cw / 2;
        if (q.seat === undefined) {
          if (q.label)
            c.pen.text(q.label, cx, ly, 12, {
              face: 'body',
              fill: MUTED,
              width: cellW - 2,
              least: 9,
            });
        } else if (!q.label) c.who(q.seat, cx, ly, seatDot * 1.2);
        else {
          const lw = Math.min(measure(q.label, 12, 'body'), cellW - seatDot - 6);
          const lx = cx - (lw + seatDot + 3) / 2;
          c.who(q.seat, lx + seatDot / 2, ly, seatDot * 1.1);
          c.pen.text(q.label, lx + seatDot + 3, ly, 12, {
            face: 'body',
            fill: MUTED,
            align: 'left',
            width: lw + 1,
            least: 9,
          });
        }
      });
    },
  };
}

// Dice

function dice(c: Ctx, p: Of<'dice'>, i: number): Laid {
  const live = uses(c, i);
  const n = p.most;
  const total = p.total !== undefined || p.look === 'lots' || p.look === 'sticks';
  const side = total && !c.alone ? (c.watch ? 34 : 52) : 0;
  const pad = c.watch ? 6 : c.alone ? 4 : 10;
  const gap = c.alone ? 14 : live && !c.watch ? 8 : c.watch ? 5 : 6;
  const large = live || !!c.alone;
  const big = large ? (c.watch ? 48 : 76) : c.watch ? 32 : 48;
  const least = large ? (c.watch ? 28 : 32) : c.watch ? 16 : 20;
  const colsFor = (w: number) => {
    const room = w - pad * 2 - side;
    const most = Math.max(
      1,
      Math.floor(
        (room + gap) /
          (Math.max(least, c.alone ? 70 : live ? (c.watch ? 36 : 44) : c.watch ? 16 : 24) + gap),
      ),
    );
    return Math.ceil(n / Math.ceil(n / most));
  };
  const h = (w: number, s: number) => {
    const cols = colsFor(w);
    const rows = Math.ceil(n / cols);
    const real = Math.min(s, (w - pad * 2 - side - gap * (cols - 1)) / cols);
    return Math.max(rows * (real + gap) - gap, total ? (c.watch ? 22 : 30) : 0) + pad * 2 + 2;
  };
  return {
    grow: live ? 2 : 0.3,
    narrow: Math.min(220, Math.min(n, 3) * 50 + side + 20),
    size: (w) => [h(w, least), h(w, live ? 60 : 38), h(w, big)],
    draw(r) {
      const { pen } = c;
      const b = inset(r, pad);
      const cols = colsFor(r.w);
      const rows = Math.ceil(n / cols);
      const room = b.w - side;
      const s = Math.min(
        big,
        (room - gap * (cols - 1)) / cols,
        (b.h - gap * (rows - 1) - 2) / rows,
      );
      const tall = Math.max(rows * (s + gap) - gap, total ? 30 : 0) + pad * 3;
      if (!c.alone) pen.box(centered(r, r.w, Math.min(r.h, tall)), SOFT, c.watch ? 10 : 14);
      if (live && s < leastOf(c)) c.tight(`Dice are ${Math.floor(s)} pt`);
      const count = p.dice.length || n;
      const across = Math.max(count, c.was?.p.kind === 'dice' ? c.was.p.dice.length : 0);
      const wide = Math.min(cols, across) * (s + gap) - gap;
      const x0 = b.x + (b.w - wide - side) / 2;
      const y0 = b.y + (b.h - (rows * (s + gap) - gap)) / 2;
      for (let k = 0; k < count; k++) {
        const t = i * SPAN + k;
        const q = {
          x: x0 + (k % cols) * (s + gap),
          y: y0 + Math.floor(k / cols) * (s + gap),
          w: s,
          h: s,
        };
        const v = p.dice[k];
        if (v === undefined) {
          pen.box(q, undefined, s * 0.2, '#c4c4cb', 1.5);
          continue;
        }
        const on = c.reach.held.has(t) || p.kept.includes(k);
        const can = c.reach.live.has(t);
        const dim = p.dim.includes(k) || !!p.stale || (live && c.acting && !can && !on);
        const fill = on ? HOLD : dim ? '#f6f6f8' : PAPER;
        const ink = dim ? '#b4b4bb' : INK;
        const edge = dim ? RULE : INK;
        const cx = q.x + s / 2;
        const cy = q.y + s / 2;
        const w = clamp(s * 0.05, 1.5, 2.5);
        if (p.look === 'lots') {
          const tri = [
            cx,
            q.y + s * 0.12,
            q.x + s * 0.9,
            q.y + s * 0.85,
            q.x + s * 0.1,
            q.y + s * 0.85,
          ];
          pen.poly(tri, fill, edge, w);
          if (v)
            pen.poly(
              [cx, q.y + s * 0.12, cx + s * 0.2, q.y + s * 0.485, cx - s * 0.2, q.y + s * 0.485],
              ink,
              ink,
              w,
            );
        } else if (p.look === 'sticks') {
          pen.box({ x: cx - s * 0.2, y: q.y, w: s * 0.4, h: s }, v ? fill : ink, s * 0.2, edge, w);
          if (v) pen.mark('cross', cx, cy, s * 0.22, ink);
        } else {
          pen.raised(q, fill, s * 0.2, w, dim ? 0 : 2.5, edge);
          if (p.look === 'pips') pen.pips(v, cx, cy, s, ink);
          else pen.text(String(v), cx, cy, s * 0.5, { fill: ink, width: s - 6 });
        }
        // The crown passes over a die the game plays down.
        const aside = can && !on && p.dim.includes(k);
        area(c, t, q, {
          quiet: !can && p.total !== undefined,
          ...(aside ? { aside: true as const } : {}),
        });
      }
      if (p.total !== undefined) {
        const k = Math.min(side - 8, b.h, 44) / 2;
        const x = x0 + wide + side / 2 + 4;
        const y = b.y + b.h / 2;
        pen.disc(x, y, k, p.seat !== undefined ? seatColor(p.seat) : PAPER, INK, 2);
        pen.text(String(p.total), x, y, k * 1.05, { width: k * 1.6 });
        c.areas.push({
          r: { x: x - k, y: y - k, w: k * 2, h: k * 2 },
          label: spoken(c.tell.total(p)),
        });
      }
    },
  };
}

// Choices

function choices(c: Ctx, given: Of<'choices'>, i: number): Laid {
  const p =
    given.range && !atHand(c.shown, c.held, given.range) ? { ...given, range: undefined } : given;
  const bh = c.watch ? 32 : 42;
  const gap = c.watch ? 5 : 8;
  const tool = toolOf(c.shown, c.held);
  const draw = (ch: Choice, k: number, r: Rect, left: boolean) => {
    const t = i * SPAN + k;
    const can = c.reach.live.has(t);
    const on = !!ch.on || c.reach.held.has(t) || (!!p.tool && ch.id === tool);
    const label = c.reach.labels.get(t) ?? ch.label;
    button(c, r, label, { ...ch, on, off: ch.off || (!can && !on), left });
    area(c, t, r, ch.main && can ? { main: true } : {});
  };

  if (p.range) {
    const g = p.range;
    const count = Math.floor((g.max - g.min) / g.step) + 1;
    const words = (v: number) => g.label.replace('{n}', String(v));
    const short = count <= (c.watch ? 6 : 10);
    const cols = (w: number) =>
      Math.ceil(
        count / Math.ceil(count / Math.max(1, Math.floor((w + gap) / (c.watch ? 40 : 46)))),
      );
    const extra = p.items.length ? bh + gap : 0;
    const jump = short || c.watch ? 0 : jumpOf(g);
    const h = (w: number) => (short ? Math.ceil(count / cols(w)) * (bh + gap) - gap : bh) + extra;
    return {
      grow: 0,
      size: (w) => [h(w), h(w), h(w)],
      draw(r) {
        if (short) {
          const n = cols(r.w);
          const w = (r.w - gap * (n - 1)) / n;
          for (let k = 0; k < count; k++) {
            const q = {
              x: r.x + (k % n) * (w + gap),
              y: r.y + Math.floor(k / n) * (bh + gap),
              w,
              h: bh,
            };
            const v = g.min + k * g.step;
            button(c, q, String(v));
            c.areas.push({ r: q, label: c.tell.range(g, v), cell: CONTROL.step + i * STEPS + k });
          }
        } else {
          const v = rangeOf(c.shown, c.held, i);
          const base = CONTROL.range + i * 3;
          const side = jump ? 40 : bh + 4;
          const sp = jump ? 5 : gap;
          const edge = (side + sp) * (jump ? 2 : 1);
          const at = (k: number): Rect => ({
            x: k < 0 ? r.x + (-k - 1) * (side + sp) : r.x + r.w - k * (side + sp) + sp,
            y: r.y,
            w: side,
            h: bh,
          });
          const mid = { x: r.x + edge, y: r.y, w: r.w - 2 * edge, h: bh };
          if (jump)
            for (const k of [0, 1]) {
              const q = at(k ? 1 : -1);
              const ok = k ? v + g.step <= g.max : v > g.min;
              button(c, q, '', { off: !ok });
              c.pen.text(`${k ? '+' : '-'}${jump}`, q.x + q.w / 2, q.y + q.h / 2 - 1, 13, {
                fill: ok ? INK : FAINT,
                width: q.w - 6,
                least: 9,
              });
              if (ok)
                c.areas.push({
                  r: q,
                  label: `${jump} ${k ? 'more' : 'less'}`,
                  cell: CONTROL.jump + i * 2 + k,
                });
            }
          for (const [q, k, ok, m, l] of [
            [at(jump ? -2 : -1), 0, v > g.min, 'minus', 'Less'],
            [at(jump ? 2 : 1), 1, v < g.max, 'plus', 'More'],
          ] as const) {
            button(c, q, '', { off: !ok });
            c.pen.mark(m, q.x + q.w / 2, q.y + q.h / 2 - 1, 14, ok ? INK : FAINT);
            if (ok) c.areas.push({ r: q, label: l, cell: base + k });
          }
          button(c, mid, words(v), { main: true });
          c.areas.push({ r: mid, label: c.tell.range(g, v), cell: base + 2, main: true });
        }
        const w = (r.w - gap * (p.items.length - 1)) / Math.max(1, p.items.length);
        p.items.forEach((ch, k) => {
          draw(ch, k, { x: r.x + k * (w + gap), y: r.y + h(r.w) - bh, w, h: bh }, false);
        });
      },
    };
  }

  const shape = c.was?.p.kind === 'choices' ? (c.was.p as Of<'choices'>) : p;
  const n = Math.max(shape.most, shape.items.length, p.items.length);
  if (!n) return { grow: 0, size: () => [0, 0, 0], draw() {} };
  const longest = Math.max(
    40,
    ...shape.items.map(
      (ch) =>
        measure(ch.label, c.watch ? 13 : 15) +
        (ch.value ? measure(ch.value, 15) + 10 : 0) +
        (ch.mark || ch.art || ch.seat !== undefined ? 26 : 0) +
        24,
    ),
  );
  const subs = shape.items.some((ch) => ch.sub);
  const listed = p.look === 'list' || (!p.look && subs && n > 2);
  const rowH = subs ? (c.watch ? 44 : 52) : p.look === 'chips' ? (c.watch ? 32 : 36) : bh;
  const colsFor = (w: number) => {
    const fitN = Math.max(1, Math.floor((w + gap) / (Math.min(longest, c.watch ? 70 : 130) + gap)));
    let cols =
      p.cols ?? (listed ? (n > 4 && w > 260 && longest < w / 2 ? 2 : 1) : Math.min(n, fitN));
    // Three short labels share a row on a watch.
    const snug = (w - gap * (cols - 1)) / cols;
    const short =
      !subs &&
      snug >= 44 &&
      shape.items.every(
        (ch) =>
          !ch.value &&
          !ch.mark &&
          !ch.art &&
          ch.seat === undefined &&
          measure(ch.label, 12) <= snug - 10,
      );
    if (p.cols && c.watch && !short) cols = Math.min(cols, Math.max(1, Math.floor(w / 56)));
    return Math.ceil(n / Math.ceil(n / cols));
  };
  const full = (w: number) => Math.ceil(n / colsFor(w)) * (rowH + gap) - gap;
  return {
    grow: listed ? 1 : 0.2,
    narrow: 120,
    size(w) {
      const f = full(w);
      if (p.id === MENU_ID) return [Math.min(f, rowH + gap + PAGER), f, f];
      const least = Math.min(f, (rowH + gap) * (c.watch ? 1 : 2) + PAGER);
      return [least, f, f];
    },
    draw(r) {
      const cols = colsFor(r.w);
      const rows = Math.ceil(n / cols);
      let shownRows = rows;
      let pages = 1;
      if (full(r.w) > r.h + 1) {
        shownRows = Math.max(1, Math.floor((r.h - PAGER) / (rowH + gap)));
        pages = Math.ceil(p.items.length / (shownRows * cols)) || 1;
      }
      const per = shownRows * cols;
      const page = pageOf(c, p, pages);
      const used = shownRows * (rowH + gap) - gap + (pages > 1 ? PAGER + gap : 0);
      const y0 = r.y + Math.max(0, (r.h - used) / 2);
      const w = (r.w - gap * (cols - 1)) / cols;
      const list = p.items.slice(page * per, page * per + per);
      list.forEach((ch, k) => {
        const row = Math.floor(k / cols);
        const inRow = Math.min(cols, list.length - row * cols);
        const x0 = r.x + (listed ? 0 : ((cols - inRow) * (w + gap)) / 2);
        draw(
          ch,
          page * per + k,
          { x: x0 + (k % cols) * (w + gap), y: y0 + row * (rowH + gap), w, h: rowH },
          listed,
        );
      });
      if (pages > 1) pager(c, { x: r.x, y: y0 + used - PAGER, w: r.w, h: PAGER }, i, page, pages);
    },
  };
}

// Keys

function keys(c: Ctx, p: Of<'keys'>, i: number): Laid {
  const entered = (e: { a11y?: Words }, l: string) => {
    if (!e.a11y) return l;
    const w = c.tell.words(e.a11y, l);
    return spoken({ label: l, about: [...(w.guessed ? [] : [w.label]), ...(w.about ?? [])] });
  };
  const e = c.shown.enter?.part === i ? c.shown.enter : undefined;
  const typed = e ? (c.held.keys ?? []) : [];
  const gap = p.layout === 'letters' ? 4 : c.watch ? 4 : 6;
  const bh = c.watch ? 32 : 40;
  const own = e && e.submit === undefined;
  const inline = p.layout === 'letters';
  const entry = !p.bare && (e || p.shown !== undefined || p.layout === 'rack');
  const slots =
    e?.length ??
    Math.max(p.shown?.length ?? 0, p.layout === 'rack' ? Math.min(p.keys.length, 7) : 0);
  const eh = entry ? (c.watch ? 30 : 40) : 0;
  // A short entry shares its row with the buttons.
  const beside = !!e && !inline && !!entry && slots <= (c.watch ? 4 : 6);
  const foot = e && !inline && !beside ? bh + gap : 0;
  const LEAST = leastOf(c);
  const rowsOf = (w: number): number[][] => {
    const all = p.keys.map((_, k) => k);
    if (inline && all.length === 26) return [all.slice(0, 10), all.slice(10, 19), all.slice(19)];
    const cols =
      p.cols ??
      (p.layout === 'digits'
        ? 5
        : Math.min(all.length, Math.max(1, Math.floor((w + gap) / (c.watch ? 34 : 52)))));
    const per = Math.ceil(all.length / Math.ceil(all.length / cols));
    const out: number[][] = [];
    for (let k = 0; k < all.length; k += per) out.push(all.slice(k, k + per));
    return out;
  };
  const widest = (rows: number[][]) =>
    Math.max(...rows.map((r, k) => r.length + (inline && e && k === rows.length - 1 ? 3 : 0)));
  const h = (w: number, s: number) => {
    const rows = rowsOf(w);
    const n = widest(rows);
    const kw = Math.min(s, (w - gap * (n - 1)) / n);
    const kh = inline ? Math.max(kw * 1.35, 30) : kw;
    return eh + (entry ? 8 : 0) + rows.length * (kh + gap) - gap + foot + (foot ? 4 : 0);
  };
  return {
    grow: 1.5,
    size: (w) => [
      h(w, inline ? 22 : c.watch ? 28 : 34),
      h(w, 46),
      h(w, p.layout === 'rack' ? 58 : 50),
    ],
    draw(r) {
      const { pen } = c;
      const rows = rowsOf(r.w);
      const n = widest(rows);
      const fixed = eh + (entry ? 8 : 0) + foot + (foot ? 4 : 0);
      const kw = Math.min(p.layout === 'rack' ? 58 : 50, (r.w - gap * (n - 1)) / n);
      const kh = Math.min(
        inline ? Math.max(kw * 1.35, 30) : kw,
        (r.h - fixed + gap) / rows.length - gap,
      );
      if (kw < (inline ? 24 : LEAST - 0.5) || kh < LEAST - 0.5)
        c.tight(`Keys are ${Math.floor(Math.min(kw, kh))} pt`);
      const total = fixed + rows.length * (kh + gap) - gap;
      let y = r.y + Math.max(0, (r.h - total) / 2);
      if (entry) {
        const text = e ? typed.map((k) => p.keys[k].key) : [...(p.shown ?? '')];
        const count = Math.max(slots, text.length, 1);
        const del = beside ? eh + gap : 0;
        const go = beside && own ? (c.watch ? eh : Math.min(110, r.w * 0.34)) + gap : 0;
        const room = r.w - del - go;
        const sw = Math.min(eh - 4, (room - 4 * (count - 1)) / count);
        const span = count * (sw + 4) - 4;
        const x0 = r.x + (r.w - span - del - go) / 2;
        if (beside) {
          const label = enterLabel(e, typed.length);
          const ready = c.reach.live.has(CONTROL.enter);
          const b = { x: x0 + span + gap, y, w: eh, h: eh };
          button(c, b, '', { off: !typed.length });
          pen.mark('left', b.x + eh / 2, y + eh / 2 - 1, 14, typed.length ? INK : FAINT);
          if (typed.length)
            c.areas.push({ r: b, label: 'Delete', cell: CONTROL.erase, aside: true });
          if (own) {
            const g = { x: b.x + del, y, w: go - gap, h: eh };
            button(c, g, c.watch ? '' : label, { off: !ready, main: true });
            if (c.watch)
              pen.mark('check', g.x + g.w / 2, y + eh / 2 - 1, 14, ready ? PAPER : FAINT);
            if (ready)
              c.areas.push({ r: g, label: entered(e, label), cell: CONTROL.enter, main: true });
          }
        }
        for (let k = 0; k < count; k++) {
          const q = { x: x0 + k * (sw + 4), y, w: sw, h: eh - 3 };
          if (text[k]) {
            pen.raised(q, e ? HOLD : PAPER, 7, 2, 2);
            pen.text(text[k].toUpperCase(), q.x + sw / 2, q.y + q.h / 2, Math.min(22, sw * 0.6), {
              width: sw - 2,
              least: 8,
            });
          } else pen.box(q, SOFT, 7);
        }
        c.areas.push({
          r: { x: x0, y, w: count * (sw + 4), h: eh },
          label: text.length ? `Entered: ${text.join(' ')}` : 'Nothing entered',
        });
        y += eh + 8;
      }
      const label = e ? enterLabel(e, typed.length) : '';
      const ready = c.reach.live.has(CONTROL.enter);
      rows.forEach((row, ri) => {
        const ends = inline && e && ri === rows.length - 1;
        const extra = ends ? kw * 1.5 + gap : 0;
        const w = row.length * (kw + gap) - gap + extra * 2;
        let x = r.x + (r.w - w) / 2;
        const end = (cell: number, l: string, ok: boolean, m: MiniMark) => {
          const q = { x, y, w: kw * 1.5, h: kh };
          button(c, q, '', { off: !ok, main: cell === CONTROL.enter });
          pen.mark(
            m,
            q.x + q.w / 2,
            q.y + kh / 2 - 1,
            13,
            !ok ? FAINT : cell === CONTROL.enter ? PAPER : INK,
          );
          if (ok)
            c.areas.push({
              r: q,
              label: l,
              cell,
              ...(cell === CONTROL.enter ? { main: true as const } : { aside: true as const }),
            });
          x += extra;
        };
        if (ends) end(CONTROL.enter, entered(e, label), ready && !!own, 'check');
        for (const k of row) {
          const key = p.keys[k];
          const t = i * SPAN + k;
          const q = { x, y, w: kw, h: kh - 2 };
          const used = c.reach.held.has(t);
          const can = c.reach.live.has(t);
          const off = key.off || used || (!can && c.acting);
          // A key turned off keeps its tone, flat, so results stay readable.
          const kept = key.off && !used && key.tone !== undefined;
          const fill = kept
            ? tintColor(key.tone!, c.accent)
            : off
              ? '#f6f6f8'
              : key.tone !== undefined
                ? tintColor(key.tone, c.accent)
                : PAPER;
          const ink = off && !kept ? '#b4b4bb' : inkOn(fill);
          if (kept) pen.box(q, fill, 8);
          else if (off) pen.box(q, fill, 8, RULE, 1.5);
          else pen.raised(q, fill, Math.min(10, kw * 0.25), inline ? 1.5 : 2, 2);
          const sub = key.sub && kh >= 36;
          pen.text(
            key.key.toUpperCase(),
            x + kw / 2,
            y + q.h / 2 - (sub ? q.h * 0.1 : 0),
            Math.min(24, kw * 0.55, kh * 0.5),
            { fill: ink, width: kw - 4, least: 8 },
          );
          if (sub)
            pen.text(key.sub!.toUpperCase(), x + kw / 2, y + q.h * 0.78, 11, {
              face: 'body',
              fill: (off && !kept) || fill === INK ? ink : MUTED,
            });
          area(c, t, { x: x - gap / 2, y: y - gap / 2, w: kw + gap, h: kh + gap }, { quiet: true });
          x += kw + gap;
        }
        if (ends) end(CONTROL.erase, 'Delete', typed.length > 0, 'left');
        y += kh + gap;
      });
      if (foot) {
        y += 4;
        const items: [number, string, boolean, boolean][] = [
          [CONTROL.erase, 'Delete', typed.length > 0, false],
        ];
        if (!c.watch) items.push([CONTROL.clear, 'Clear', typed.length > 0, false]);
        if (own) items.push([CONTROL.enter, label, ready, true]);
        const w = (r.w - 8 * (items.length - 1)) / items.length;
        items.forEach(([cell, l, ok, main], k) => {
          const q = { x: r.x + k * (w + 8), y, w, h: bh };
          button(c, q, l, { off: !ok, main });
          if (ok)
            c.areas.push({
              r: q,
              label: main ? entered(e!, l) : l,
              cell,
              ...(main ? { main: true as const } : { aside: true as const }),
            });
        });
      }
    },
  };
}

// Roster

function roster(c: Ctx, p: Of<'roster'>, i: number): Laid {
  const n = Math.max(1, p.most);
  const tags = p.players.some((q) => q.tag);
  const live = uses(c, i);
  if (p.strip && n <= (c.watch ? 3 : 4))
    return {
      grow: 0,
      size: () => [28, 28, 28],
      draw(r) {
        const w = Math.min(r.w / n, 120);
        const x0 = r.x + (r.w - w * p.players.length) / 2;
        p.players.forEach((q, k) => {
          const b = { x: x0 + k * w + 3, y: r.y, w: w - 6, h: r.h };
          const t = i * SPAN + k;
          const on = !!q.on || c.reach.held.has(t);
          const can = c.reach.live.has(t);
          c.pen.box(b, on ? HOLD : can ? PAPER : SOFT, r.h / 2, on || can ? INK : undefined, 1.5);
          const tw = Math.min(measure(q.tag ?? '', 13), b.w - 40);
          const x = b.x + (b.w - tw - 26) / 2;
          c.who(q.seat, x + 10, b.y + b.h / 2, 24, q.out);
          c.pen.text(q.tag ?? '', x + 26, b.y + b.h / 2, 13, {
            align: 'left',
            width: tw + 1,
            fill: q.out ? FAINT : INK,
          });
          area(c, i * SPAN + k, b);
        });
      },
    };
  const cw = c.watch ? 52 : 64;
  const ch = (c.watch ? 54 : 66) + (tags ? 14 : 0);
  const cols = (w: number) => Math.ceil(n / Math.ceil(n / Math.max(1, Math.floor(w / cw))));
  const h = (w: number) => Math.ceil(n / cols(w)) * (ch + 6) - 6;
  return {
    grow: 0.3,
    size: (w) => [Math.min(h(w), ch + PAGER), h(w), h(w)],
    draw(r) {
      const k = cols(r.w);
      let rows = Math.ceil(n / k);
      let pages = 1;
      if (h(r.w) > r.h + 1) {
        rows = Math.max(1, Math.floor((r.h - PAGER) / (ch + 6)));
        pages = Math.ceil(p.players.length / (rows * k)) || 1;
      }
      const per = rows * k;
      const page = pageOf(c, p, pages);
      const w = Math.min(r.w / k, 96);
      const y0 = r.y + Math.max(0, (r.h - rows * (ch + 6) + 6 - (pages > 1 ? PAGER : 0)) / 2);
      const list = p.players.slice(page * per, page * per + per);
      list.forEach((q, m) => {
        const t = i * SPAN + page * per + m;
        const row = Math.floor(m / k);
        const inRow = Math.min(k, list.length - row * k);
        const b = {
          x: r.x + (r.w - inRow * w) / 2 + (m % k) * w + 2,
          y: y0 + row * (ch + 6),
          w: w - 4,
          h: ch,
        };
        const on = !!q.on || c.reach.held.has(t);
        const can = c.reach.live.has(t);
        const dim = !!q.out || (live && c.acting && !can && !on && !c.reach.used.has(t));
        if (on) c.pen.box(b, HOLD, 12, INK, 2);
        else if (can) c.pen.box(b, PAPER, 12, INK, 2);
        else c.pen.box(b, SOFT, 12);
        const cx = b.x + b.w / 2;
        const face = c.watch ? 30 : 38;
        c.who(q.seat, cx, b.y + 6 + face / 2, face, dim);
        if (q.out) c.pen.mark('cross', cx, b.y + 6 + face / 2, face * 0.5, MUTED);
        const name = c.name(q.seat);
        c.pen.text(name, cx, b.y + face + 16, 12, {
          fill: dim ? FAINT : INK,
          width: b.w - 6,
          least: 9,
        });
        if (q.tag)
          c.pen.text(q.tag, cx, b.y + face + 30, 11, {
            face: 'body',
            fill: dim ? FAINT : MUTED,
            width: b.w - 6,
            least: 9,
          });
        area(c, t, b);
      });
      if (pages > 1)
        pager(c, { x: r.x, y: y0 + rows * (ch + 6), w: r.w, h: PAGER }, i, page, pages);
    },
  };
}

// Scene

function scene(c: Ctx, p: Of<'scene'>, i: number): Laid {
  const k = p.height / p.width;
  const live = uses(c, i);
  // The scale at which the smallest target is large enough.
  let need = 0;
  p.spots.forEach((s, j) => {
    if (c.reach.used.has(i * SPAN + j))
      need = Math.max(need, leastOf(c) / Math.min(s.r[2], s.r[3]));
  });
  const paint = (v: MiniPaint | undefined, plain: string | undefined) =>
    v === undefined || (PAINTS as readonly unknown[]).includes(v)
      ? plain
      : artColor(v as ArtTone, p.accent);
  return {
    grow: 3,
    size: (w) => [Math.min(w * k, live ? need * p.height : 60), w * k, w * k],
    draw(r) {
      const s = Math.min(r.w / p.width, r.h / p.height);
      if (live && s < need - 0.01)
        c.tight(`Scene targets are ${Math.floor((s / need) * leastOf(c))} pt`);
      const b = centered(r, p.width * s, p.height * s);
      const base = { width: p.width, height: p.height, accent: p.accent, shapes: [] } as Scene;
      const boxOf = (q: readonly number[]): Rect => ({
        x: b.x + q[0] * s,
        y: b.y + q[1] * s,
        w: q[2] * s,
        h: q[3] * s,
      });
      const stateOf = (j: number) => {
        const t = i * SPAN + j;
        const held = c.reach.held.has(t);
        return { held, marked: !held && !!c.held.path?.length && c.reach.next.has(t) };
      };
      const over = new Map<number, number>();
      p.spots.forEach((sp, j) => {
        if (sp.card !== undefined) over.set(sp.card, j);
      });
      const words: Rect[] = [];
      p.shapes.forEach((sh, n) => {
        if ('card' in sh) {
          const q = boxOf(sh.r);
          // How much of the card later cards leave showing.
          let top = q.h;
          let seen = q.w;
          for (let m = n + 1; m < p.shapes.length; m++) {
            const o = p.shapes[m];
            if (!('card' in o)) continue;
            const d = boxOf(o.r);
            const across = Math.min(q.x + q.w, d.x + d.w) - Math.max(q.x, d.x);
            const down = Math.min(q.y + q.h, d.y + d.h) - Math.max(q.y, d.y);
            if (across <= 0 || down <= 0) continue;
            if (d.y > q.y + 1 && across > q.w * 0.4) top = Math.min(top, d.y - q.y);
            else if (d.x > q.x + 1 && down > q.h * 0.5) seen = Math.min(seen, d.x - q.x);
          }
          const j = over.get(n);
          const { held, marked } = j === undefined ? { held: false, marked: false } : stateOf(j);
          if (marked) c.pen.box(inset(q, -3), HOLD, 8, INK, 1.5);
          c.pen.card(sh.card, q, { on: held || !!sh.card.on, top, seen, flat: top < q.h });
          if (held) c.pen.box(q, undefined, Math.min(10, q.w * 0.16), INK, 3);
          return;
        }
        if ('art' in sh) {
          const [x, y] = [b.x + sh.at[0] * s, b.y + sh.at[1] * s];
          const fill = sh.artTone === undefined ? PAPER : artColor(sh.artTone, c.accent);
          const d = sh.size * s;
          c.pen.drawn(sh.art, x, y, d, fill, { tone: sh.artTone, dim: sh.dim });
          words.push({ x: x - d / 2, y: y - d / 2, w: d, h: d });
          return;
        }
        if ('piece' in sh) {
          c.pen.piece(sh.piece, b.x + sh.at[0] * s, b.y + sh.at[1] * s, sh.size * s);
          return;
        }
        const look = lookOf(base, sh.shape);
        const real = (v: MiniPaint | undefined) =>
          (PAINTS as readonly unknown[]).includes(v)
            ? (v as never)
            : v === undefined
              ? undefined
              : ('ink' as never);
        const shape = { ...sh.shape, fill: real(sh.fill), line: real(sh.line) } as SceneShape;
        const open = 'path' in shape && !shape.closed;
        for (const m of sceneMarks({ ...base, shapes: [shape] }, s * 2)) {
          if (m.text) {
            const w = measure(m.text.text, m.text.size * s);
            const h = m.text.size * s;
            words.push({ x: b.x + m.text.x * s - w / 2, y: b.y + m.text.y * s - h / 2, w, h });
          }
          c.pen.marks.push({
            fill: look.fill ? paint(sh.fill, m.fill) : undefined,
            line: look.line ? paint(sh.line ?? (open ? sh.fill : undefined), m.line) : undefined,
            width: m.width * s,
            paths: m.paths.map((q) => q.map((v, j) => (j % 2 ? b.y : b.x) + v * s)),
            ...(m.text
              ? {
                  text: {
                    text: m.text.text,
                    x: b.x + m.text.x * s,
                    y: b.y + m.text.y * s,
                    size: m.text.size * s,
                    face: 'display' as const,
                  },
                }
              : {}),
          });
        }
      });
      if (p.label || p.a11y) c.areas.push({ r: b, label: spoken(c.tell.group(p)) });
      p.spots.forEach((sp, j) => {
        const t = i * SPAN + j;
        const q = boxOf(sp.r);
        const { held, marked } = stateOf(j);
        const side = Math.min(q.w, q.h);
        const round = sp.round ? q.w : Math.min(8, side / 4);
        const k = clamp(side * 0.14, 3.5, 6);
        const cx = q.x + q.w / 2;
        const cy = q.y + q.h / 2;
        // A dot in the middle would hide words there, so a thicker band marks those spots.
        const worded =
          marked &&
          words.some(
            (o) => o.x < cx + k && o.x + o.w > cx - k && o.y < cy + k && o.y + o.h > cy - k,
          );
        if ((held || worded) && sp.card === undefined) {
          // A yellow band edged in ink shows on any ground.
          const w = clamp(side * 0.14, 3.5, 6);
          c.pen.box(inset(q, w / 2 - 1), undefined, round, INK, w + 3);
          c.pen.box(inset(q, w / 2 - 1), undefined, round, HOLD, w);
        } else if (marked && sp.card === undefined) {
          c.pen.box(inset(q, 1), undefined, round, INK, 4.5);
          c.pen.box(inset(q, 1), undefined, round, HOLD, 2);
          c.pen.disc(cx, cy, k, HOLD, INK, 1.5);
        }
        area(c, t, q, { quiet: !sp.a11y, ...(sp.round ? { round: true as const } : {}) });
      });
    },
  };
}

// Groups

function groups(c: Ctx, p: Of<'groups'>, i: number): Laid {
  const gap = c.watch ? 4 : 5;
  const bh = c.watch ? 30 : 36;
  const live = (!!p.move && c.acting) || (c.was?.p.kind === 'groups' && !!c.was.p.move);
  const foot = live ? bh + gap * 1.5 : 0;
  const most = Math.max(...p.groups.map((g) => g.size));
  const named = p.groups.some((g) => g.label);
  const labelW = named ? Math.max(...p.groups.map((g) => measure(g.label ?? '', 12, 'body'))) : 0;
  // Long names go above their groups.
  const head = labelW > 54 ? 18 : 0;
  const sideW = named && !head ? clamp(labelW + 10, 24, 64) : 0;
  const longest = Math.max(...p.items.map((x) => measure(x.label, 13)));
  const per = (w: number) => {
    const fitN = Math.max(1, Math.floor((w - sideW + gap) / (clamp(longest + 14, 40, 90) + gap)));
    const rows = Math.ceil(most / fitN);
    // Smaller type keeps a crowded arrangement on fewer rows.
    const snug = Math.floor((w - sideW + gap) / (clamp(longest * 0.8 + 10, 40, 72) + gap));
    const fewer = p.groups.length * rows > 4 ? Math.ceil(most / Math.max(1, snug)) : rows;
    return Math.ceil(most / fewer);
  };
  const lines = (w: number) => p.groups.reduce((a, g) => a + Math.ceil(g.size / per(w)), 0);
  const between = gap * 1.6;
  const fixed = (w: number) =>
    foot +
    head * p.groups.length +
    (lines(w) - p.groups.length) * gap +
    (p.groups.length - 1) * between +
    4;
  const h = (w: number, rh: number) => lines(w) * rh + fixed(w);
  return {
    grow: 1.5,
    size: (w) => [h(w, live ? leastOf(c) : 22), h(w, c.watch ? 30 : 42), h(w, 56)],
    draw(r) {
      const { pen } = c;
      const n = per(r.w);
      const rh = Math.min(56, (r.h - fixed(r.w)) / lines(r.w));
      if (live && rh < leastOf(c) - 0.5) c.tight(`Grouped items are ${Math.floor(rh)} pt`);
      const w = Math.min(140, (r.w - sideW - gap * (n - 1) - 4) / n);
      const total = sideW + n * (w + gap) - gap;
      const x0 = r.x + (r.w - total) / 2;
      let y = r.y + Math.max(0, (r.h - h(r.w, rh)) / 2) + 2;
      const order = orderOf(p, c.held);
      const of = groupsOf(p);
      let at = 0;
      p.groups.forEach((g, k) => {
        const rows = Math.ceil(g.size / n);
        const gh = rows * (rh + gap) - gap;
        if (p.groups.length > 1)
          pen.box({ x: x0 - 2, y: y - 3, w: total + 4, h: gh + head + 6 }, SOFT, 10);
        if (g.label && head)
          pen.text(g.label, x0 + total / 2, y + head / 2 - 2, 13, { width: total - 8, least: 9 });
        else if (g.label)
          pen.text(g.label, x0 + sideW / 2, y + gh / 2, 12, {
            face: 'body',
            fill: MUTED,
            width: sideW - 4,
            least: 9,
          });
        y += head;
        for (let m = 0; m < g.size; m++, at++) {
          const j = order[at];
          const item = p.items[j];
          const t = i * SPAN + j;
          const q = {
            x: x0 + sideW + (m % n) * (w + gap),
            y: y + Math.floor(m / n) * (rh + gap),
            w,
            h: rh,
          };
          const b = inset(q, 1);
          const held = c.reach.held.has(t);
          const next = c.reach.next.has(t);
          const moved = p.ordered ? j !== at : of[j] !== k;
          if (item.fixed || !live) pen.box(b, live ? RULE : PAPER, 9, live ? undefined : RULE, 1.5);
          else
            pen.raised(
              { ...b, h: b.h - 2 },
              held
                ? HOLD
                : next
                  ? mix(HOLD, PAPER, 0.35)
                  : moved
                    ? tintColor('accent', c.accent)
                    : PAPER,
              9,
              held || next ? 2.5 : 1.5,
              2,
            );
          const room = b.w - 8;
          const two = b.h >= 34 && measure(item.label, 12) > room && item.label.includes(' ');
          const ls = two ? wrap(item.label, room, 12, 2) : [item.label];
          const fs = two ? 12 : Math.min(c.watch ? 13 : 15, b.h * 0.5);
          ls.forEach((l, z) => {
            pen.text(l, b.x + b.w / 2, b.y + b.h / 2 - 1 + (z - (ls.length - 1) / 2) * 14, fs, {
              width: room,
              least: 9,
              fill: item.fixed && live ? MUTED : INK,
            });
          });
          area(c, t, q);
        }
        y += gh + between;
      });
      if (live) {
        const cell = CONTROL.range + i * 3 + 2;
        const ok = c.reach.live.has(cell);
        const q = {
          x: r.x + Math.max(0, (r.w - 200) / 2),
          y: y - between + gap * 1.5,
          w: Math.min(r.w, 200),
          h: bh,
        };
        button(c, q, p.label, { main: true, off: !ok });
        if (ok) {
          const said = p.does ? spoken(c.tell.words(p.does, p.label)) : p.label;
          c.areas.push({ r: q, label: said, cell, main: true });
        }
      }
    },
  };
}

export function layPart(c: Ctx, p: Part, i: number): Laid {
  let l: Laid;
  switch (p.kind) {
    case 'grid':
      l = grid(c, p, i);
      break;
    case 'track':
      l = track(c, p, i);
      break;
    case 'hand':
      l = hand(c, p, i);
      break;
    case 'table':
      l = table(c, p, i);
      break;
    case 'dice':
      l = dice(c, p, i);
      break;
    case 'choices':
      l = choices(c, p, i);
      break;
    case 'stats':
      l = stats(c, p);
      break;
    case 'keys':
      l = keys(c, p, i);
      break;
    case 'roster':
      l = roster(c, p, i);
      break;
    case 'scene':
      l = scene(c, p, i);
      break;
    case 'groups':
      l = groups(c, p, i);
      break;
  }
  if (!p.panel) return l;
  const d = c.watch ? 6 : 10;
  return {
    ...l,
    size: (w) => l.size(w - 2 * d).map((v) => v + 2 * d) as [number, number, number],
    draw(r) {
      c.pen.box(r, SOFT, 14);
      l.draw(inset(r, d));
    },
  };
}
