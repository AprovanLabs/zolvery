// Arranges a mini view's parts, prompt, and bar in the room given.
import type { Seat } from '../../api';
import type { MiniRoom } from '../../mini';
import type { SceneMark } from '../../play/outline';
import { sidesFrom } from '../widget';
import { MENU, MINI_LIMITS, type MiniSetup, type MiniShown, type Part, SPAN } from './check';
import { nameSeats, scoreWords, sentences, spoken, teller, turnWords } from './describe';
import {
  centered,
  FAINT,
  fit,
  HOLD,
  INK,
  MUTED,
  measure,
  mix,
  PAPER,
  Pen,
  type Rect,
  seatColor,
  twoLines,
  wrap,
} from './paint';
import { type Area, button, type Ctx, type Laid, layPart } from './parts';
import {
  atHand,
  CONTROL,
  choosing,
  MENU_ID,
  type MiniHeld,
  offers,
  opened,
  pickedOf,
  picksNow,
  reach,
  wayIn,
} from './select';

/** One moment of a match in mini mode, as seat `me` sees it. */
export interface MiniFrame {
  shown: MiniShown;
  held: MiniHeld;
  me: Seat;
  seats: number;
  /** Seats to move. Empty once over. */
  turn: Seat[];
  over: boolean;
  won: boolean;
  /** Seats that won. */
  winners: Seat[];
  /** How it ended, in words for `me`. */
  verdict?: string;
  /** Words from the platform, such as why a move was refused. */
  said?: string;
  /** True when `me` is to move and nothing is offered. */
  stuck: boolean;
  /** Names of the teams, and whether all seats play together. */
  teams?: string[];
  coop?: boolean;
  /** Drawn from what spectators see. */
  watching?: boolean;
  /** A passing moment, with nothing to tap. */
  still?: boolean;
  /** The moment before the move that led to a still one, whose layout it keeps. */
  was?: MiniFrame;
}

/** The button at the end of the bar. */
export type MiniTool =
  | { again: true; label: string; strong?: boolean }
  | { action: string; label: string; icon: 'next' | 'again' | 'refresh'; strong?: boolean };

export interface MiniChrome {
  /** The game's name. */
  name: string;
  /** Each seat's name. */
  names: string[];
  /** Names of pictures the host holds, for the game and for each seat. */
  icon?: string;
  faces?: (string | null | undefined)[];
  /** Shows people by their initial where there is no face. */
  people?: boolean;
  /** Replaces the words worked out here. */
  words?: string;
  /** Stands in the bar in place of the game's name. */
  title?: string;
  /** Null leaves the place empty. */
  tool?: MiniTool | null;
  /** Adds a button that opens the picker. */
  picker?: boolean;
  /** Whether tapping the bar opens the full game. */
  opens?: boolean;
  /** Words on the button shown when a turn can't be played here. */
  elsewhere?: string;
  /** Shows the game's icon and name in place of parts. */
  cover?: boolean;
}

export interface MiniLayout {
  w: number;
  h: number;
  marks: SceneMark[];
  areas: Area[];
  idle?: number;
  private: boolean;
  /** Everything about this moment in words. */
  status: string;
  /** Why the layout doesn't fit, when it doesn't. */
  tight?: string;
  /** Words in a watch's bar that were cut off. */
  cut?: string;
  /** Room in the bar a host may cover. `later` when the game's own words stand there. */
  spare?: { r: Rect; later: boolean };
}

/** Where each part of a layout went. */
export interface Placed {
  p: Part;
  i: number;
  r: Rect;
  used: number[];
  columns: boolean;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** The room a layout is made for, in points. */
export function miniRoom(given: unknown, watch = false): { w: number; h: number; room: MiniRoom } {
  const ok =
    Array.isArray(given) && given.length === 2 && given.every((v) => Number.isFinite(v) && v > 0);
  const [gw, gh] = ok ? (given as number[]) : watch ? [176, 160] : [320, 340];
  const down = (v: number) => Math.floor(v / 4) * 4;
  if (watch) return { w: down(clamp(gw, 140, 240)), h: down(clamp(gh, 120, 260)), room: 'watch' };
  const w = down(clamp(gw, 280, 480));
  const h = down(clamp(gh, Math.max(280, w / 2), Math.min(640, w * 2)));
  return { w, h, room: w / h > 1.3 ? 'wide' : h / w > 1.3 ? 'tall' : 'square' };
}

const sum = (l: number[]) => l.reduce((a, b) => a + b, 0);

/** Shares `room` among parts stacked in a column `w` wide. */
function share(parts: Laid[], w: number, room: number) {
  const sizes = parts.map((p) => {
    const [a, b, c] = p.size(w).map((v) => Math.max(0, v || 0));
    return [a, Math.max(a, b), Math.max(a, b, c)];
  });
  const at = (k: number) => sum(sizes.map((s) => s[k]));
  const [least, want, most] = [at(0), at(1), at(2)];
  let hs: number[];
  if (room <= least) hs = sizes.map((s) => (least ? (s[0] * room) / least : 0));
  else if (room <= want) {
    const f = (room - least) / (want - least || 1);
    hs = sizes.map((s) => s[0] + (s[1] - s[0]) * f);
  } else if (room >= most) hs = sizes.map((s) => s[2]);
  else {
    hs = sizes.map((s) => s[1]);
    let left = room - want;
    for (let pass = 0; pass < 4 && left > 0.5; pass++) {
      const open = hs.map((_, i) => i).filter((i) => hs[i] < sizes[i][2] - 0.5);
      const weight = sum(open.map((i) => parts[i].grow + 0.05));
      let given = 0;
      for (const i of open) {
        const add = Math.min(sizes[i][2] - hs[i], (left * (parts[i].grow + 0.05)) / weight);
        hs[i] += add;
        given += add;
      }
      left -= given;
    }
  }
  return { hs, least, want, most };
}

function column(parts: Laid[], r: Rect, gap: number) {
  const { hs } = share(parts, r.w, r.h - gap * (parts.length - 1));
  const used = sum(hs) + gap * (parts.length - 1);
  const spare = Math.max(0, r.h - used);
  // A little of the spare room goes between parts.
  const extra = parts.length > 1 ? Math.min(gap, spare / (parts.length + 1)) : 0;
  let y = r.y + (spare - extra * (parts.length - 1)) / 2;
  parts.forEach((p, i) => {
    p.draw({ x: r.x, y, w: r.w, h: hs[i] });
    y += hs[i] + gap + extra;
  });
}

const BOARD = new Set(['grid', 'track', 'scene']);

function arrange(
  items: { p: Part; l: Pick<Laid, 'size' | 'grow' | 'draw' | 'narrow'> }[],
  r: Rect,
  gap: number,
  c: Ctx,
) {
  if (!items.length) return;
  const all = items.map((i) => i.l);
  const stacked = share(all, r.w, r.h - gap * (all.length - 1));
  const need = stacked.least + gap * (all.length - 1);
  const lead = items.findIndex((i) => BOARD.has(i.p.kind));
  if (lead >= 0 && items.length > 1 && (r.w / r.h > 1.25 || need > r.h + 1)) {
    const rest = items.filter((_, i) => i !== lead).map((i) => i.l);
    const main = items[lead].l;
    const sideW = clamp(Math.max(...rest.map((l) => l.narrow ?? 0), r.w * 0.36), 80, r.w * 0.55);
    const mainW = r.w - sideW - gap * 1.5;
    const a = share([main], mainW, r.h);
    const b = share(rest, sideW, r.h - gap * (rest.length - 1));
    const fits = a.least <= r.h + 1 && b.least + gap * (rest.length - 1) <= r.h + 1;
    const better = a.hs[0] > stacked.hs[lead] * 1.12;
    if (fits && (better || need > r.h + 1)) {
      const left = lead === 0;
      const mx = left ? r.x : r.x + r.w - mainW;
      const sx = left ? r.x + r.w - sideW : r.x;
      const one = () => main.draw({ x: mx, y: r.y, w: mainW, h: r.h });
      const two = () => column(rest, { x: sx, y: r.y, w: sideW, h: r.h }, gap);
      for (const go of left ? [one, two] : [two, one]) go();
      return;
    }
  }
  if (need > r.h + 2) c.tight(`The parts need ${Math.ceil(need)} pt of ${Math.floor(r.h)}`);
  column(all, r, gap);
}

/** Draws a restart arrow: most of a circle, clockwise, ending in an arrowhead at the top right. */
function again(pen: Pen, x: number, y: number, r: number, color: string) {
  const pts: number[] = [];
  const end = Math.PI * 1.75;
  for (let i = 0; i <= 20; i++) {
    const a = end - Math.PI * 1.7 * (1 - i / 20);
    pts.push(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  const [ex, ey] = pts.slice(-2);
  const k = r * 0.75;
  pen.stroke([...pts, ex, ey - k], color, 2);
  pen.stroke([ex - k, ey, ex, ey], color, 2);
}

const touches = (a: Area) =>
  a.cell !== undefined || !!a.open || !!a.again || !!a.action || !!a.pick;

function finish(areas: Area[], w: number, h: number): Area[] {
  const out: Area[] = [];
  let main = false;
  for (const a of areas) {
    const x = clamp(Math.round(a.r.x), 0, w);
    const y = clamp(Math.round(a.r.y), 0, h);
    const x1 = clamp(Math.round(a.r.x + a.r.w), 0, w);
    const y1 = clamp(Math.round(a.r.y + a.r.h), 0, h);
    if (!(x1 > x && y1 > y)) continue;
    const b: Area = { ...a, r: { x, y, w: x1 - x, h: y1 - y }, label: a.label.slice(0, 160) };
    if (b.main) {
      if (main) delete b.main;
      main = true;
    }
    out.push(b);
  }
  // Labels give way first when there are too many, and those of a board's cells before others.
  const spare = Math.max(0, MINI_LIMITS.taps - out.filter(touches).length);
  const idle = out.filter((a) => !touches(a));
  const kept = new Set(
    [...idle.filter((a) => !a.minor), ...idle.filter((a) => a.minor)].slice(0, spare),
  );
  return out
    .filter((a) => touches(a) || kept.has(a))
    .slice(0, MINI_LIMITS.taps)
    .map(({ minor: _, ...a }) => a);
}

type Room = { w: number; h: number; room: MiniRoom };

/** Where the parts of `f` go, looking past a menu opened over them. */
function placedIn(f: MiniFrame, setup: MiniSetup, size: Room, chrome: MiniChrome): Placed[] {
  const plan: Placed[] = [];
  lay(f, setup, size, chrome, plan);
  if (!plan.length && f.held.path?.length) {
    const { path: _, ...held } = f.held;
    lay({ ...f, held }, setup, size, chrome, plan);
  }
  return plan;
}

const STRIPS = new Set(['choices', 'stats', 'dice', 'keys']);

/** The place each of `parts` keeps, or null when they differ too much to keep any. */
function keep(plan: Placed[], parts: { p: Part; i: number }[]) {
  const free = plan.slice();
  const out = new Map<number, { at: Placed; same: boolean }>();
  const pair = (fits: (a: Part, b: Part) => boolean, same: boolean) => {
    for (const { p, i } of parts) {
      if (out.has(i)) continue;
      const k = free.findIndex((q) => fits(q.p, p));
      if (k >= 0) out.set(i, { at: free.splice(k, 1)[0], same });
    }
  };
  pair((a, b) => a.kind === b.kind && a.id === b.id, true);
  pair((a, b) => a.kind === b.kind, true);
  if (!out.size) return null;
  // A strip that took another's place is drawn there. A hand that appears
  // where buttons stood waits for the next turn.
  pair((a, b) => STRIPS.has(a.kind) && STRIPS.has(b.kind), false);
  return parts.every(({ p, i }) => out.has(i) || STRIPS.has(p.kind) || p.kind === 'hand')
    ? out
    : null;
}

/** Lays out `f` in `w` by `h` points. */
export function layMini(
  f: MiniFrame,
  setup: MiniSetup,
  size: Room,
  chrome: MiniChrome,
): MiniLayout {
  const plan = f.still && f.was && !f.over ? placedIn(f.was, setup, size, chrome) : [];
  return lay(f, setup, size, chrome, [], plan);
}

/** Lays out `f` and tells where each part went. */
export function layMiniPlaced(f: MiniFrame, setup: MiniSetup, size: Room, chrome: MiniChrome) {
  const placed: Placed[] = [];
  const layout = lay(f, setup, size, chrome, placed);
  return { layout, placed };
}

function lay(
  f: MiniFrame,
  setup: MiniSetup,
  size: Room,
  chrome: MiniChrome,
  plan: Placed[],
  kept: Placed[] = [],
): MiniLayout {
  const { w, h } = size;
  const watch = size.room === 'watch';
  const s = f.shown;
  const held: MiniHeld = f.still
    ? kept.length && f.was?.held.pages
      ? { pages: f.was.held.pages }
      : {}
    : f.held;
  const tell = teller(s, held, f.me, chrome.names);
  const name = tell.name;
  const fill = (t?: string) => (t ? nameSeats(t, f.me, chrome.names) : '');
  const r = reach(s, held);
  const acting = !f.over && !f.still && !f.watching && f.turn.includes(f.me) && offers(s);
  const menu = acting ? choosing(s, held) : [];

  // Words
  const other = f.turn.find((t) => t !== f.me);
  const mine = !f.over && f.turn.includes(f.me);
  const own = fill(s.prompt);
  const stock = turnWords(f, chrome.names, chrome.people);
  let prompt =
    fill(f.said) ||
    fill(r.ask) ||
    (menu.length
      ? menu.length === 1
        ? 'Are you sure?'
        : 'Choose one'
      : held.path?.length
        ? 'Choose where to move'
        : own);
  if (f.over) prompt = fill(f.said) || own;
  if (chrome.words && !f.over && !held.path?.length && !f.said) prompt = chrome.words;
  // A watch draws shorter words where it can. Spoken ones stay whole.
  let drawn = prompt;
  if (watch && !f.over) {
    if (prompt === own && own && s.brief) drawn = fill(s.brief);
    else if (drawn === 'Choose where to move') drawn = 'Where to?';
  }
  const hint =
    watch && !f.over && !chrome.people && !mine && other !== undefined ? 'Thinking…' : stock;
  const verdict = f.over ? (chrome.words ?? stock) : '';
  const status = [
    f.over ? verdict : stock,
    prompt !== stock ? prompt : '',
    fill(s.a11y?.label ?? s.a11y?.kind),
    ...(s.a11y?.about ?? []).map((t) => nameSeats(t, f.me, chrome.names, false)),
    scoreWords(f, chrome.names),
  ]
    .filter(Boolean)
    .join(' · ');

  const at = acting ? opened(s, held) : undefined;
  const via = acting && !menu.length ? wayIn(s, held) : undefined;

  /** `bare` leaves out the bar's own buttons, and `only` the parts opened input doesn't use. */
  const build = (passive: boolean, bare = false, only = false) => {
    const pen = new Pen(setup.art, setup.accent, setup.files, setup.usual);
    let tight: string | undefined;
    let cut: string | undefined;
    plan.length = 0;
    const areas: Area[] = [];
    const who: Ctx['who'] = (seat, x, y, d, dim) => {
      const p = s.sides[seat] ?? { seat };
      const plain = !p.art && !p.mark && !p.shape && !p.label && p.seat !== undefined;
      const face = chrome.faces?.[seat];
      if (plain && (face || chrome.people)) {
        const k = d * 0.4;
        const c = dim ? mix(seatColor(seat), PAPER, 0.4) : seatColor(seat);
        pen.disc(x, y, k, c, dim ? FAINT : INK, Math.max(1.2, d * 0.06));
        if (face)
          pen.image(face, { x: x - k * 0.78, y: y - k * 0.78, w: k * 1.56, h: k * 1.56 }, true);
        else
          pen.text((chrome.names[seat] ?? '?').slice(0, 1).toUpperCase(), x, y, k * 1.1, {
            fill: dim ? MUTED : INK,
            width: k * 1.4,
            least: 6,
          });
        return;
      }
      if (!dim) return pen.piece(p, x, y, d);
      const from = pen.marks.length;
      pen.piece(p, x, y, d);
      for (let i = from; i < pen.marks.length; i++) {
        const m = pen.marks[i];
        pen.marks[i] = {
          ...m,
          fill: m.fill && mix(m.fill, PAPER, 0.45),
          line: m.line && mix(m.line, PAPER, 0.45),
          ...(m.image ? { alpha: 0.55 } : {}),
        };
      }
    };
    const empty = reach({ ...s, taps: [], picks: [], enter: undefined }, {});
    const c: Ctx = {
      pen,
      shown: passive ? { ...s, enter: undefined } : s,
      held: passive ? {} : held,
      reach: passive || f.still ? empty : r,
      areas,
      me: f.me,
      seats: f.seats,
      watch,
      acting: acting && !passive,
      accent: setup.accent,
      name,
      tell,
      who,
      tight: (why) => {
        tight ??= why;
      },
      width: w - (watch ? 16 : 24),
    };

    const pad = watch ? 8 : 12;
    const gap = watch ? 5 : 10;
    const barH = watch ? 22 : 40;
    const sides = sidesOf(f);
    const solo = f.seats === 1 || !!f.coop;
    let lines = setup.lines ?? 1;
    if (!watch && sides.length > 2 && !solo) lines = Math.max(1, lines);
    if (watch) lines = Math.min(lines, h < 150 ? 1 : 2);

    // On a watch the strip sits on top and also carries the prompt.
    const body: Rect = watch
      ? { x: pad, y: 4 + barH + 2, w: w - 2 * pad, h: h - barH - 6 - pad }
      : { x: pad, y: pad, w: w - 2 * pad, h: h - barH - pad - 8 };
    const take = (d: number, below = false) => {
      const q = { x: body.x, y: below ? body.y + body.h - d : body.y, w: body.w, h: d };
      if (!below) body.y += d + gap * 0.6;
      body.h -= d + gap * 0.6;
      return q;
    };

    let inBar = '';
    let strong = false;
    if (watch) {
      inBar = f.over ? verdict : drawn || hint;
      strong = true;
      // A longer prompt gets lines of its own.
      if (!f.over && lines > 1) {
        const text = inBar;
        inBar = '';
        const q = take(lines * 15);
        const two = twoLines(text, q.w, 13, 10);
        if (!two) cut = text;
        const ls = two?.lines ?? wrap(text, q.w, 13, lines);
        ls.forEach((l, i) => {
          pen.text(l, w / 2, q.y + q.h / 2 + (i - (ls.length - 1) / 2) * 15, two?.size ?? 13, {
            width: q.w + 1,
          });
        });
      }
    } else {
      if (f.over) [inBar, strong] = [verdict, true];
      else if (!lines)
        [inBar, strong] = prompt ? [prompt, true] : [chrome.title ?? chrome.name, false];
      else
        inBar =
          chrome.title ??
          (chrome.people && !mine && other !== undefined ? name(other) : chrome.name);
      // Words that have nowhere else to go take a line of their own.
      const crowded = sides.length > 2 && !solo;
      const n = lines || (crowded && (f.said || (f.over && chrome.words)) ? 1 : 0);
      if (n) {
        const lh = 20;
        const q = take(n * lh + 4);
        const text =
          f.over && sides.length > 2 && !solo
            ? [verdict, prompt.startsWith(verdict) ? '' : prompt].filter(Boolean).join(' · ')
            : prompt || (f.over ? '' : stock);
        const fs = n === 1 ? fit(text, q.w, 15, 12) : fit(text, q.w * n * 0.9, 15, 12);
        const ls = wrap(text, q.w, fs, n);
        ls.forEach((l, i) => {
          pen.text(l, w / 2, q.y + q.h / 2 + (i - (ls.length - 1) / 2) * lh, fs, {
            width: q.w,
            fill: prompt || f.over ? INK : MUTED,
          });
        });
        if (text) areas.push({ r: q, label: text });
      }
    }

    // What follows the parts: a way out, or another game.
    const foot = watch ? 30 : 42;
    const tool = chrome.tool;
    if (passive) {
      const label = chrome.elsewhere ?? (watch ? 'Continue on iPhone' : 'Open in Zolvery');
      const q = centered(take(foot, true), Math.min(body.w, 220), foot);
      button(c, q, label, { main: true });
      areas.push({ r: q, label, open: true, main: true });
    } else if (watch && tool && f.over) {
      const q = take(foot, true);
      const label = 'again' in tool ? 'Play again' : tool.label;
      button(c, q, label, { main: true });
      areas.push({ r: q, main: true, ...toolArea(tool, label) });
    }

    if (menu.length && !passive) {
      const part: Part = {
        id: MENU_ID,
        kind: 'choices',
        items: menu.map((t, i) => ({
          id: String(i),
          label: t.label ?? 'Play',
          ...(t.mark ? { mark: t.mark } : {}),
          ...(t.art ? { art: t.art, artTone: t.artTone } : {}),
          ...(menu.length === 1 ? { main: true as const } : {}),
        })),
        most: menu.length,
        look: menu.some((t) => (t.label ?? '').length > 14) ? 'list' : 'buttons',
        cols: menu.length === 4 ? 2 : undefined,
      };
      const back = centered(take(foot, true), Math.min(body.w, 140), foot);
      const live = new Set(menu.map((_, i) => i));
      const mc: Ctx = {
        ...c,
        held: { pages: held.pages },
        reach: { ...empty, live, used: live },
        tell: teller(
          { ...s, parts: [part], taps: [], picks: [], enter: undefined },
          {},
          f.me,
          chrome.names,
        ),
      };
      const l = layPart(mc, part, 0);
      const before = areas.length;
      column([l], body, gap);
      for (const a of areas.slice(before))
        if (a.cell !== undefined && a.cell < menu.length) {
          const t = menu[a.cell];
          if (t.a11y) a.label = spoken(tell.action(t));
          a.cell += CONTROL.choose;
        }
      button(c, back, 'Back');
      areas.push({ r: back, label: 'Back', cell: CONTROL.back, aside: true });
    } else if (chrome.cover) {
      const line = watch ? 20 : 28;
      const side = Math.max(0, Math.min(body.w, body.h - line - gap, watch ? 72 : 140));
      const top = body.y + (body.h - side - gap - line) / 2;
      if (chrome.icon && side > 16)
        pen.image(chrome.icon, { x: (w - side) / 2, y: top, w: side, h: side }, false);
      const q = { x: body.x, y: top + side + gap, w: body.w, h: line };
      pen.text(chrome.name, w / 2, q.y + line / 2, watch ? 15 : 20, { width: q.w, least: 11 });
      areas.push({ r: body, label: chrome.name });
    } else {
      const picks = c.acting ? picksNow(s, held) : [];
      const added = picks.filter((p) => p.submit > MENU);
      if (c.acting && (added.length || at || via)) {
        const row: { cell: number; label: string; ok: boolean; main?: boolean }[] = [];
        if (at || (via && only)) row.push({ cell: CONTROL.back, label: 'Back', ok: true });
        if (via) row.push({ cell: CONTROL.via, label: via.label!, ok: true });
        const picked = pickedOf(s, held);
        for (const p of added) {
          const n = picked.filter((t) => p.from.includes(t)).length;
          row.push({
            cell: p.submit,
            label: r.labels.get(p.submit) ?? p.label?.replace('{n}', String(n)) ?? 'Done',
            ok: r.live.has(p.submit),
            main: true,
          });
        }
        const fh = watch ? 30 : 38;
        const q = take(fh, true);
        const g = watch ? 5 : 8;
        const backW =
          row[0]?.cell === CONTROL.back && row.length > 1 ? Math.min(80, q.w * 0.28) : 0;
        const rest = row.length - (backW ? 1 : 0);
        const each = Math.min(200, (q.w - backW - g * (row.length - 1)) / rest);
        let x = q.x + (q.w - backW - each * rest - g * (row.length - 1)) / 2;
        row.forEach((b, k) => {
          const box = { x, y: q.y, w: backW && !k ? backW : each, h: fh };
          x += box.w + g;
          button(c, box, b.label, { main: b.main, off: !b.ok });
          if (b.ok)
            areas.push({
              r: box,
              label: b.label,
              cell: b.cell,
              ...(b.main
                ? { main: true as const }
                : b.cell === CONTROL.back
                  ? { aside: true as const }
                  : {}),
            });
        });
      }
      const path = held.path ?? [];
      const ahead = via
        ? s.taps
            .filter((t) => path.every((x, k) => t.path[k] === x))
            .flatMap((t) => t.path.slice(path.length))
        : [];
      const involved = new Set(
        [...ahead, ...picks.flatMap((p) => [...p.from, p.submit])].map((t) => Math.floor(t / SPAN)),
      );
      const shown = s.parts.map((p, i) => ({
        p: passive && p.kind === 'choices' ? { ...p, range: undefined } : p,
        i,
      }));
      const places = kept.length
        ? keep(
            kept,
            shown.filter(
              ({ p, i }) => !(watch && p.optional) && layPart(c, p, i).size(body.w)[2] > 0,
            ),
          )
        : null;
      if (places)
        for (const { p, i } of shown) {
          const place = places.get(i);
          if (!place) continue;
          const { at, same } = place;
          const used = new Set(same ? at.used.map((t) => i * SPAN + t) : []);
          layPart(
            {
              ...c,
              reach: { ...empty, used },
              ...(same ? { was: { p: at.p, columns: at.columns } } : {}),
            },
            p,
            i,
          ).draw(at.r);
        }
      let items = (places ? [] : shown)
        .filter(({ p }) => !(watch && p.optional))
        .filter(
          ({ p, i }) =>
            !only ||
            involved.has(i) ||
            (p.kind === 'choices' && !!p.range && atHand(s, held, p.range)),
        )
        .map(({ p, i }) => {
          const l = layPart(c, p, i);
          const draw = (r: Rect) => {
            const used = [...c.reach.used].filter((t) => Math.floor(t / SPAN) === i);
            plan.push({
              p,
              i,
              r,
              used: used.map((t) => t % SPAN),
              columns: p.kind === 'grid' && c.tell.columns(i).size > 0,
            });
            l.draw(r);
          };
          return { p, l: { ...l, draw } };
        })
        .filter(({ l }) => l.size(body.w)[2] > 0);
      const needs = () => sum(items.map(({ l }) => l.size(body.w)[0])) + gap * (items.length - 1);
      if (needs() > body.h + 1) items = items.filter(({ p }) => !p.optional);
      if (passive) items = items.filter(({ p }) => p.kind !== 'choices' && p.kind !== 'keys');
      arrange(items, body, gap, c);
    }

    const bar: Rect = watch
      ? { x: pad, y: 4, w: w - 2 * pad, h: barH }
      : { x: 4, y: h - barH - 4, w: w - 8, h: barH };
    const aside = c.acting && r.live.has(CONTROL.menu);
    const said = watch && !f.over && inBar ? prompt || stock : inBar;
    // Words about a move under way stay in view.
    const midway = !f.over && strong && !!prompt && prompt !== own && !f.said;
    let spare: MiniLayout['spare'];
    const lend =
      chrome.picker && !watch && !bare && !midway
        ? (r: Rect, said: boolean) => {
            spare = { r, later: said && strong };
          }
        : undefined;
    cut ??= drawBar(c, f, chrome, sides, bar, inBar, strong, aside, bare, said, lend);
    return { pen, areas, tight, cut, spare };
  };

  // A match that can only be watched offers the way to the full game.
  const idle = (f.stuck || (!!f.watching && !f.over)) && !f.still;
  let only = false;
  let out = build(idle);
  if (out.tight && (at || via)) {
    only = true;
    out = build(idle, false, true);
  }
  const tight = f.stuck ? undefined : out.tight;
  const cut = out.cut;
  const over = () => out.areas.filter(touches).length > MINI_LIMITS.taps;
  // A full board takes the places of the bar's buttons.
  if (over() && acting) out = build(idle, true, only);
  const many = over();
  if ((tight || many) && acting) out = build(true);
  let areas = finish(out.areas, w, h);
  // Where only a way to another page is left, the crown has to reach it.
  const cells = areas.filter((a) => a.cell !== undefined);
  if (watch && cells.every((a) => a.aside)) for (const a of cells) delete a.aside;
  if (f.still) areas = areas.map(({ r, label }) => ({ r, label }));
  return {
    w,
    h,
    marks: out.pen.marks,
    areas,
    ...(held.path?.length && !f.still ? { idle: CONTROL.idle } : {}),
    private: s.private && !f.watching,
    status,
    ...(tight || many ? { tight: tight ?? 'More than 100 places to tap' } : {}),
    ...(cut && !f.over ? { cut } : {}),
    ...(out.spare ? { spare: out.spare } : {}),
  };
}

const toolArea = (t: MiniTool, label = t.label): Partial<Area> & { label: string } =>
  'again' in t ? { again: true, label } : { action: t.action, label };

interface Side {
  seat: Seat;
  seats: Seat[];
  name?: string;
}

/** The seat that stands for each side the bar shows, the player's first. */
export const miniSides = (f: MiniFrame): Seat[] => sidesOf(f).map((s) => s.seat);

/** Which of those sides `seat` is on, if the bar shows it. */
export function miniSideOf(f: MiniFrame, seat: Seat | undefined): number | undefined {
  const i = seat === undefined ? -1 : sidesOf(f).findIndex((s) => s.seats.includes(seat));
  return i < 0 ? undefined : i;
}

/** The sides the bar shows, the player's first. */
function sidesOf(f: MiniFrame): Side[] {
  const focus = f.turn.includes(f.me) ? f.me : (f.turn[0] ?? f.winners[0]);
  const teams = f.teams?.length ?? 0;
  if (teams > 1 && f.seats > teams) {
    return sidesFrom(f.me % teams, teams, focus === undefined ? undefined : focus % teams).map(
      (t, i) => {
        const seats = Array.from({ length: f.seats }, (_, k) => k).filter((k) => k % teams === t);
        return { seat: i === 0 ? f.me : seats[0], seats, name: f.teams![t] };
      },
    );
  }
  return sidesFrom(f.me, f.seats, focus).map((seat) => ({ seat, seats: [seat] }));
}

/** The least width worth offering a host in the bar. */
const SPARE = 140;

function drawBar(
  c: Ctx,
  f: MiniFrame,
  chrome: MiniChrome,
  sides: Side[],
  bar: Rect,
  words: string,
  strong: boolean,
  aside: boolean,
  bare: boolean,
  said: string,
  lend?: (r: Rect, said: boolean) => void,
) {
  const { pen, watch } = c;
  const s = f.shown;
  const cy = bar.y + bar.h / 2;
  const lit = (d: Side) => d.seats.some((k) => (f.over ? f.winners : f.turn).includes(k));
  const any = sides.some(lit);
  const scoreOf = (d: Side) => (s.scores ? String(s.scores[d.seat]) : '');
  const fs = watch ? 12 : 15;
  const d = watch ? 16 : 26;
  const ring = d / 2 + (watch ? 1.5 : 3);
  let left = bar.x;
  let right = bar.x + bar.w;

  if (!watch) {
    const slot = 34;
    if (chrome.picker && !bare) {
      const x = left + slot / 2;
      for (let i = 0; i < 4; i++)
        pen.box(
          { x: x - 8 + (i % 2) * 9, y: cy - 8 + (i >> 1) * 9, w: 7, h: 7 },
          undefined,
          2,
          MUTED,
          1.6,
        );
      c.areas.push({
        r: { x: left, y: bar.y, w: slot, h: bar.h },
        label: 'Choose a game',
        pick: true,
      });
      left += slot;
    } else left += 8;
    if (chrome.tool !== undefined && !bare) {
      const t = chrome.tool;
      const x = right - slot / 2 - 2;
      if (t) {
        const filled = t.strong ?? f.over;
        if (filled) pen.disc(x, cy, 14, INK);
        const color = filled ? PAPER : MUTED;
        if ('action' in t && t.icon === 'next') pen.mark('right', x + 1, cy, 14, color);
        else again(pen, x, cy, 7, color);
        c.areas.push({
          r: { x: x - slot / 2, y: bar.y, w: slot, h: bar.h },
          ...toolArea(t),
          ...(f.over ? { main: true as const } : {}),
        });
      }
      right -= slot + 4;
    } else right -= 8;
  }
  if (aside) {
    const slot = watch ? 26 : 32;
    const x = right - slot / 2;
    for (const k of [-1, 0, 1]) pen.disc(x + k * (watch ? 5 : 6), cy, watch ? 1.8 : 2.2, MUTED);
    c.areas.push({
      r: { x: right - slot, y: watch ? 2 : bar.y, w: slot, h: watch ? 26 : bar.h },
      label: 'More actions',
      cell: CONTROL.menu,
      aside: true,
    });
    right -= slot + 2;
  }
  const mid = { x: left, y: bar.y, w: right - left, h: bar.h };
  const about = sentences([
    scoreWords(f, chrome.names),
    ...s.sides.map((q, k) => {
      if (!q.a11y) return '';
      const w = c.tell.words(q.a11y, '');
      const said = [w.label, ...(w.about ?? [])].filter(Boolean).join(', ');
      return said && `${c.name(k)}: ${said}`;
    }),
  ]);
  if (!watch && chrome.opens && !bare)
    c.areas.push({
      r: mid,
      label: about ? `Open ${chrome.name}. ${about}` : `Open ${chrome.name}`,
      open: true,
    });
  else if (about) c.areas.push({ r: mid, label: watch && said ? sentences([said, about]) : about });
  else if (watch && said) c.areas.push({ r: mid, label: said });

  const mark = (side: Side, x: number) => {
    const on = lit(side);
    if (on) pen.disc(x, cy, ring, undefined, INK, watch ? 1.5 : 2);
    c.who(side.seat, x, cy, on ? d : d * 0.92, any && !on);
    if (on && f.over && !f.coop) {
      const k = watch ? 5 : 7;
      pen.disc(x - ring * 0.75, cy - ring * 0.7, k, HOLD, INK, 1.2);
      pen.mark('crown', x - ring * 0.75, cy - ring * 0.7, k * 1.2);
    }
  };
  let cut: string | undefined;
  const say = (text: string, a: number, b: number, bold = strong) => {
    if (watch && text) {
      // Two lines fit inside the strip, so a long prompt moves nothing below.
      const room = Math.max(1, b - a - 4);
      const two = twoLines(text, room, 12, 9.5, 11);
      if (two) {
        const ls = two.lines;
        ls.forEach((l, i) => {
          pen.text(l, (a + b) / 2, cy + (i - (ls.length - 1) / 2) * (two.size + 1), two.size, {
            width: room + 1,
          });
        });
        return;
      }
      cut = text;
    }
    if (text && b - a > 20)
      pen.text(text, (a + b) / 2, cy, bold ? (watch ? 12 : 14) : 13, {
        width: b - a - 6,
        face: bold ? 'display' : 'body',
        fill: bold ? INK : MUTED,
        least: 10,
      });
  };
  const num = (text: string, x: number, align: 'left' | 'right', on: boolean) =>
    pen.text(text, x, cy, fs, { align, fill: on || !any ? INK : MUTED });
  const width = (side: Side) => ring * 2 + (scoreOf(side) ? 4 + measure(scoreOf(side), fs) : 0);
  /** Offers the room between `a` and `b`, or the whole middle when that is too narrow. */
  const offer = (a: number, b: number, said: boolean) => {
    if (!lend) return;
    const [x, end] = b - a >= SPARE ? [a, b] : [left, right];
    const from = Math.ceil(x);
    const w = Math.floor(end) - from;
    if (w >= SPARE) lend({ x: from, y: bar.y, w, h: bar.h }, said);
  };

  if (f.seats === 1 || f.coop) {
    const score = s.score ?? (s.scores ? String(s.scores[f.me]) : '');
    const sw = score ? measure(score, fs) + 8 : 0;
    if (score) pen.text(score, right - 2, cy, fs, { align: 'right' });
    let x = left;
    if (f.coop && f.seats > 1)
      for (const side of sides.slice(0, watch ? 2 : 4)) {
        mark(side, x + ring);
        x += ring * 2 + 2;
      }
    else if (chrome.icon && !watch) {
      pen.image(chrome.icon, { x, y: cy - 12, w: 24, h: 24 }, false);
      x += 30;
    }
    const text = words || (watch ? chrome.name : '');
    if (watch) {
      say(text, x, right - sw);
      return cut;
    }
    offer(x, right - sw, !!text);
    if (text)
      pen.text(text, x + 2, cy, strong ? 14 : 13, {
        align: 'left',
        width: right - sw - x - 4,
        face: strong ? 'display' : 'body',
        fill: strong ? INK : MUTED,
      });
    return;
  }

  if (sides.length === 2) {
    const [a, b] = sides;
    mark(a, left + ring);
    num(scoreOf(a), left + ring * 2 + 4, 'left', lit(a));
    mark(b, right - ring);
    num(scoreOf(b), right - ring * 2 - 4, 'right', lit(b));
    const edge = Math.max(width(a), width(b));
    offer(left + edge + 2, right - edge - 2, !!words);
    // A long prompt on a watch uses the room beside the shorter score.
    if (watch && words && measure(words, 11) > right - left - 2 * edge - 4)
      say(words, left + width(a), right - width(b));
    else say(words, left + edge, right - edge);
    return cut;
  }

  // On a watch, words matter more than every score.
  if (watch && words) {
    const side = sides.find(lit) ?? sides[0];
    mark(side, left + ring);
    const score = scoreOf(sides[0]);
    const sw = score ? measure(score, fs) + 4 : 0;
    if (score) num(score, right, 'right', true);
    say(words, left + ring * 2, right - sw);
    return cut;
  }
  offer(left, left, false);
  const shown = watch ? sides.slice(0, 3) : sides;
  if (watch && !shown.some(lit)) {
    const up = sides.find(lit);
    if (up) shown[shown.length - 1] = up;
  }
  const hidden = f.seats - sum(shown.map((x) => x.seats.length));
  const more = hidden > 0 && !f.teams ? `+${hidden}` : '';
  const mw = more ? measure(more, 12, 'body') + 6 : 0;
  const slot = (right - left - mw) / shown.length;
  shown.forEach((side, i) => {
    const x = left + slot * i + Math.max(0, (slot - width(side)) / 2);
    mark(side, x + ring);
    pen.text(scoreOf(side), x + ring * 2 + 3, cy, fs, {
      align: 'left',
      fill: lit(side) || !any ? INK : MUTED,
      width: Math.max(10, slot - ring * 2 - 4),
      least: 9,
    });
  });
  if (more) pen.text(more, right, cy, 12, { align: 'right', face: 'body', fill: MUTED });
}
