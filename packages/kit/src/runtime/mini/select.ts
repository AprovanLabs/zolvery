// Turns taps on a mini view into moves, keeping half-made selections between them.
import type { Json, Move } from '../../api';
import { isInt, isObject } from '../check';
import { type Draft, readDraft } from '../drafts';
import {
  type Enter,
  fillMove,
  isDrafting,
  type Later,
  MENU,
  MINI_LIMITS,
  type MiniShown,
  type Part,
  type Pick,
  type PickSet,
  type Range,
  SPAN,
  type Tap,
  VOICE_ONLY_LIMITS,
} from './check';
import { onward, type Past, recall, withPast } from './past';

/** A half-made selection, carried between taps as plain data. */
export interface MiniHeld {
  /** Targets tapped so far along a path. */
  path?: number[];
  picked?: number[];
  /** Indexes of the keys entered. */
  keys?: number[];
  tool?: string;
  /** The page shown of each paged part. */
  pages?: Record<string, number>;
  /** The number chosen in each range. */
  range?: Record<string, number>;
  /** Which item sits in each place of each `groups` part. */
  order?: Record<string, number[]>;
  /** The fills made in a puzzle, for Undo. */
  past?: Past;
  /** What the player has set up before moving. */
  draft?: Draft;
}

/** Numbers of the controls the platform adds. */
export const CONTROL = {
  idle: 9999,
  back: 9000,
  erase: 9001,
  clear: 9002,
  enter: 9003,
  /** Opens the menu of side actions. */
  menu: MENU,
  /** Opens input that shares its taps with other moves. */
  via: 9005,
  /** One for each of the moves offered under the same taps. */
  choose: 9100,
  /** Two for each part: the page before and the page after. */
  page: 9200,
  /** Three for each part: less, more, and submit. */
  range: 9300,
  /** One for each part: the next page, or the first after the last. */
  cycle: 9240,
  /** Two for each part: much less and much more. */
  jump: 9340,
  /** One for each step of a short range. */
  step: 9400,
} as const;
export const STEPS = 12;
/** The name under which an open menu keeps its page. */
export const MENU_ID = '~menu';

const partOf = (s: MiniShown, t: number): Part | undefined => s.parts[Math.floor(t / SPAN)];
const local = (t: number) => t % SPAN;

const tools = (s: MiniShown) =>
  s.parts.flatMap((p) => (p.kind === 'choices' && p.tool ? p.items.map((c) => c.id) : []));

/** The tool in use. */
export function toolOf(s: MiniShown, h: MiniHeld): string | undefined {
  const all = tools(s);
  return h.tool !== undefined && all.includes(h.tool) ? h.tool : all[0];
}

/** `s` with its automatic move offered as a tap, for when nobody played it. */
export function offered(s: MiniShown): MiniShown {
  if (!s.auto) return s;
  const { auto, offer = {}, ...rest } = s;
  const { to, label, a11y } = offer;
  const tap = { move: auto, ...(a11y ? { a11y } : {}) };
  if (to !== undefined) return { ...rest, taps: [...s.taps, { ...tap, path: [to] }] };
  const words = label ?? (s.parts.some((p) => p.kind === 'dice') ? 'Roll' : 'Continue');
  const part: Part = {
    id: '~auto',
    kind: 'choices',
    items: [{ id: '0', label: words, main: true }],
    most: 1,
  };
  return {
    ...rest,
    parts: [...s.parts, part],
    taps: [...s.taps, { ...tap, path: [s.parts.length * SPAN] }],
  };
}

/** What carries over from one turn to the next. */
export function carry(h: MiniHeld | null | undefined): MiniHeld {
  const out: MiniHeld = h?.tool ? { tool: h.tool } : {};
  if (h?.past) out.past = h.past;
  if (h?.draft) out.draft = h.draft;
  return out;
}

/** The draft carried in `given`, before the view is known. */
export function draftIn(given: unknown, most: number = MINI_LIMITS.draft): Draft | undefined {
  const d = isObject(given) ? readDraft(given.draft) : null;
  return d && JSON.stringify(d.value).length <= most ? d : undefined;
}

/** What is carried once `move` is made in `s`. */
export function moved(s: MiniShown, h: MiniHeld, move: Move): MiniHeld {
  const out = carry(h);
  if (isDrafting(move)) {
    if (s.draft) out.draft = { ...s.draft, value: move[1] as Json };
    return out;
  }
  const past = onward(s, h.past, move);
  if (past) out.past = past;
  else delete out.past;
  return out;
}

/** `s` as the player holding `given` sees it, and what of `given` still applies. */
export function settleMini(s: MiniShown, given: unknown): { s: MiniShown; held: MiniHeld } {
  const past = s.puzzle && isObject(given) ? recall(s.puzzle, given.past) : undefined;
  const shown = withPast(s, past);
  return { s: shown, held: settleHeld(shown, given, past) };
}

const tapsOf = (s: MiniShown, h: MiniHeld) => {
  const tool = toolOf(s, h);
  return s.taps.filter((t) => t.tool === undefined || t.tool === tool);
};
const along = (t: Tap, path: readonly number[]) => path.every((x, i) => t.path[i] === x);
const samePath = (a: readonly number[] | undefined, b: readonly number[]) =>
  !!a && a.length === b.length && along({ path: a as number[] }, b);

/** The path of the input opened by the taps so far. */
export function opened(s: MiniShown, h: MiniHeld): number[] | undefined {
  const path = h.path;
  if (!path?.length) return;
  const forced = path[path.length - 1] === CONTROL.via;
  const at = forced ? path.slice(0, -1) : path;
  if (!s.taps.some((t) => t.into && samePath(t.path, at))) return;
  if (forced) return at;
  return tapsOf(s, h).some((t) => !t.into && along(t, at)) ? undefined : at;
}

/** Whether input is at hand now. */
export function atHand(s: MiniShown, h: MiniHeld, x: Later): boolean {
  const at = opened(s, h);
  return at ? samePath(x.after, at) : !x.after;
}

/** The way into input that shares the taps so far with longer paths. */
export function wayIn(s: MiniShown, h: MiniHeld): Tap | undefined {
  const path = h.path;
  if (!path?.length || opened(s, h)) return;
  const on = tapsOf(s, h).filter((t) => along(t, path));
  return on.some((t) => t.path.length > path.length)
    ? on.find((t) => t.into && t.path.length === path.length)
    : undefined;
}

/** `h` without what belonged to the path left behind. */
function leave(s: MiniShown, h: MiniHeld): MiniHeld {
  const { path: _, ...rest } = h;
  if (opened(s, h)) delete rest.picked;
  if (rest.pages && MENU_ID in rest.pages) {
    const { [MENU_ID]: __, ...pages } = rest.pages;
    if (Object.keys(pages).length) rest.pages = pages;
    else delete rest.pages;
  }
  return rest;
}

const sameSet = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((x) => b.includes(x));

/** `picked` with each target traded for the first alike one that is free. */
function settled(p: Pick, picked: readonly number[]): number[] {
  if (!p.alike) return picked as number[];
  const out = picked.filter((t) => !p.alike!.some((g) => g.includes(t)));
  for (const g of p.alike) out.push(...g.slice(0, picked.filter((t) => g.includes(t)).length));
  return out.sort((a, b) => a - b);
}

/** `set` as the player would see it, keeping what was `picked` and `t` where it can. */
function spread(p: Pick, set: readonly number[], prefer: readonly number[]): number[] {
  if (!p.alike) return set.slice();
  const out = set.filter((t) => !p.alike!.some((g) => g.includes(t)));
  for (const g of p.alike) {
    const n = set.filter((t) => g.includes(t)).length;
    const first = prefer.filter((t) => g.includes(t));
    out.push(...[...first, ...g.filter((t) => !first.includes(t))].slice(0, n));
  }
  return out;
}

/** The move a pick makes with `picked`, and the words for it. */
export function pickMove(
  p: Pick,
  picked: readonly number[],
): { move: Move; label?: string; a11y?: Pick['a11y'] } | null {
  const mine = settled(
    p,
    picked.filter((t) => p.from.includes(t)).sort((a, b) => a - b),
  );
  let label = p.label?.replace('{n}', String(mine.length));
  let a11y: Pick['a11y'];
  if (p.sets) {
    const hit = p.sets.find((x) => sameSet(x.set, mine));
    a11y = hit?.a11y;
    if (!hit) return null;
    if (hit.move) return { move: hit.move, label: hit.label ?? label, a11y };
    label = hit.label ?? label;
  } else if (mine.length < p.min || mine.length > p.max) return null;
  if (!p.move) return null;
  const values = mine.map((t) => (p.values ? p.values[p.from.indexOf(t)] : local(t)));
  return { move: fillMove(p.move, values), label, a11y };
}

/** Most combinations of a free pick offered one by one. */
const FEW = 20;

/** Sets of a free pick to offer outright beside the pick itself. */
export function suggested(p: Pick): PickSet[] {
  if (p.sets) return [];
  if (p.suggest) return p.suggest;
  // Voice already offers each choice of a pick of one.
  if (p.max <= 1) return [];
  const from = p.from.filter((t) => {
    const g = p.alike?.find((x) => x.includes(t));
    return !g || g[0] === t;
  });
  const lo = Math.max(1, p.min);
  const hi = Math.min(p.max, from.length);
  const out: PickSet[] = [];
  const walk = (at: number, set: number[], n: number): boolean => {
    if (set.length === n) {
      out.push({ set });
      return out.length <= FEW;
    }
    for (let i = at; i <= from.length - (n - set.length); i++)
      if (!walk(i + 1, [...set, from[i]], n)) return false;
    return true;
  };
  for (let n = lo; n <= hi; n++)
    if (!walk(0, [], n))
      return lo === 1 && from.length <= FEW ? from.map((t) => ({ set: [t] })) : [];
  return out;
}

function toggle(p: Pick, picked: readonly number[], t: number): number[] {
  const mine = picked.filter((x) => p.from.includes(x));
  const rest = picked.filter((x) => !p.from.includes(x));
  const on = mine.includes(t);
  let next: number[];
  if (p.sets) {
    const sets = p.sets.map((x) => x.set);
    const chosen = on ? mine.filter((x) => x !== t) : [...mine, t];
    const want = settled(p, chosen);
    const group = p.alike?.find((g) => g.includes(t)) ?? [t];
    const had = mine.filter((x) => group.includes(x)).length;
    const has = (set: number[]) => set.filter((x) => group.includes(x)).length;
    const cost = (set: number[]) =>
      set.filter((x) => !want.includes(x)).length + want.filter((x) => !set.includes(x)).length;
    const able = sets.filter((x) => (on ? has(x) < had : has(x) > had));
    if (on) able.push([]);
    able.sort((a, b) => cost(a) - cost(b) || a.length - b.length);
    next = able[0] ? spread(p, able[0], on ? chosen : [t, ...mine]) : mine;
  } else if (on) next = mine.filter((x) => x !== t);
  else if (mine.length < p.max) next = [...mine, t];
  else next = p.max === 1 ? [t] : mine;
  return [...rest, ...next];
}

/** The picks at hand now. */
export const picksNow = (s: MiniShown, h: MiniHeld): Pick[] =>
  s.picks.length ? s.picks.filter((p) => atHand(s, h, p)) : s.picks;

export const pickedOf = (s: MiniShown, h: MiniHeld): number[] =>
  h.picked ?? [...new Set(picksNow(s, h).flatMap((p) => p.start))];

// Groups

type Groups = Extract<Part, { kind: 'groups' }>;

/** The group each place belongs to. */
export const groupsOf = (p: Groups): number[] =>
  p.groups.flatMap((g, k) => Array<number>(g.size).fill(k));

/** Which item sits in each place. */
export function orderOf(p: Groups, h: MiniHeld): number[] {
  const o = h.order?.[p.id];
  return o && o.length === p.items.length ? o : p.items.map((_, i) => i);
}

const canSwap = (p: Groups, of: number[], a: number, b: number) =>
  a !== b && !p.items[a].fixed && !p.items[b].fixed && (!!p.ordered || of[a] !== of[b]);

/** The move that submits `order`, or null while it can't be submitted. */
export function groupsMove(p: Groups, order: readonly number[]): Move | null {
  if (!p.move) return null;
  const of = groupsOf(p);
  if (p.change && order.every((x, i) => (p.ordered ? x === i : of[x] === of[i]))) return null;
  return fillMove(p.move, grouped(p, order));
}

function grouped(p: Groups, order: readonly number[]): Json[][] {
  const of = groupsOf(p);
  const out: Json[][] = p.groups.map(() => []);
  order.forEach((x, i) => {
    out[of[i]].push(p.items[x].value);
  });
  return out;
}

/** What keeps the swap of items `a` and `b` in the draft, when they may swap. */
export function swapDraft(p: Groups, a: number, b: number): Move | null {
  if (!p.draft || !p.items[a] || !p.items[b] || !canSwap(p, groupsOf(p), a, b)) return null;
  const order = p.items.map((_, i) => i);
  [order[a], order[b]] = [b, a];
  return fillMove(p.draft, grouped(p, order));
}

/** Places of `p` that may change. */
export const freePlaces = (p: Groups) => p.items.flatMap((x, i) => (x.fixed ? [] : [i]));

/**
 * The arrangement that puts the items `chosen`, in turn, in the free places.
 * Whatever is left fills the remaining places, keeping its own where it can.
 */
export function arranged(p: Groups, chosen: readonly number[]): number[] | null {
  const free = freePlaces(p);
  if (chosen.some((x) => !free.includes(x)) || new Set(chosen).size !== chosen.length) return null;
  const order = p.items.map((_, i) => i);
  chosen.forEach((x, k) => {
    order[free[k]] = x;
  });
  const open = free.slice(chosen.length);
  const stays = new Set(p.ordered ? [] : open.filter((at) => !chosen.includes(at)));
  const left = free.filter((x) => !chosen.includes(x) && !stays.has(x));
  open
    .filter((at) => !stays.has(at))
    .forEach((at, k) => {
      order[at] = left[k];
    });
  return order;
}

export function entered(s: MiniShown, h: MiniHeld): string {
  const e = s.enter;
  const p = e && s.parts[e.part];
  return p?.kind === 'keys' ? (h.keys ?? []).map((i) => p.keys[i].key).join('') : '';
}

export function enterMove(s: MiniShown, e: Enter, keys: readonly number[]): Move {
  const text = entered(s, { keys: keys as number[] });
  const value: Json =
    e.as === 'indexes'
      ? keys.slice()
      : e.as === 'number'
        ? Number(text)
        : e.as === 'lower'
          ? text.toLowerCase()
          : e.as === 'upper'
            ? text.toUpperCase()
            : text;
  return fillMove(e.move, value);
}

export const enterLabel = (e: Enter, n: number) =>
  typeof e.label === 'string' ? e.label : (e.label[n] ?? e.label[e.label.length - 1] ?? 'Enter');

export function rangeOf(s: MiniShown, h: MiniHeld, i: number): number {
  const p = s.parts[i];
  if (p?.kind !== 'choices' || !p.range) return 0;
  const v = h.range?.[p.id];
  const { min, max, step, start } = p.range;
  return v !== undefined && isInt(v, min, max) && (v - min) % step === 0 ? v : start;
}

/** How far a long range jumps at once. */
export function jumpOf(g: Range): number {
  const n = (g.max - g.min) / g.step;
  return n < 30 ? 0 : g.step * (n < 100 ? 5 : n <= 400 ? 10 : n <= 1000 ? 25 : 50);
}

/** The moves that share the taps made so far, when the player must choose among them. */
export function choosing(s: MiniShown, h: MiniHeld): Tap[] {
  const path = h.path ?? [];
  if (!path.length) return [];
  const on = tapsOf(s, h).filter((t) => along(t, path));
  if (on.some((t) => t.path.length > path.length)) return [];
  const hits = distinct(on);
  return asks(hits) ? hits.slice(0, MINI_LIMITS.menu) : [];
}

const asks = (hits: readonly Tap[]) =>
  hits.some((t) => t.confirm) ||
  (hits.length > 1 && (hits.some((t) => t.into) || hits.every((t) => t.label)));

function distinct(hits: readonly Tap[]): Tap[] {
  const seen = new Map<string, Tap>();
  for (const t of hits) {
    const k = t.into ? 'into' : JSON.stringify(t.move);
    if ((t.move || t.into) && !seen.has(k)) seen.set(k, t);
  }
  return [...seen.values()];
}

const ints = (v: unknown, most: number) =>
  Array.isArray(v) ? v.filter((x) => Number.isInteger(x)).slice(0, most) : [];

/** Drops whatever of a carried selection no longer applies. */
export function settleHeld(s: MiniShown, given: unknown, past?: Past): MiniHeld {
  if (!isObject(given)) return {};
  const h: MiniHeld = {};
  if (typeof given.tool === 'string') h.tool = given.tool;
  if (past) h.past = past;
  const d = s.draft && draftIn(given, s.voiceOnly ? VOICE_ONLY_LIMITS.draft : undefined);
  if (d && d.name === s.draft!.name && d.key === s.draft!.key) h.draft = d;
  const path = ints(given.path, 8);
  if (path.length) {
    const on = tapsOf(s, h).filter((t) => along(t, path));
    h.path = path;
    const g = partOf(s, path[0]);
    const swap =
      path.length === 1 &&
      g?.kind === 'groups' &&
      !!g.move &&
      !!g.items[local(path[0])] &&
      !g.items[local(path[0])].fixed;
    if (
      !swap &&
      !on.some((t) => t.path.length > path.length) &&
      !choosing(s, h).length &&
      !opened(s, h)
    )
      delete h.path;
  }
  const picks = picksNow(s, h);
  if (Array.isArray(given.picked) && picks.length)
    h.picked = ints(given.picked, 100).filter((t) => picks.some((p) => p.from.includes(t)));
  if (isObject(given.order)) {
    const kept: Record<string, number[]> = {};
    for (const p of s.parts) {
      if (p.kind !== 'groups' || !p.move || p.draft) continue;
      const o: number[] = ints(given.order[p.id], p.items.length);
      const n = p.items.length;
      if (
        o.length === n &&
        new Set(o).size === n &&
        o.every((x, i) => x >= 0 && x < n && (x === i || !p.items[i].fixed))
      )
        kept[p.id] = o;
    }
    if (Object.keys(kept).length) h.order = kept;
  }
  if (s.enter) {
    const p = s.parts[s.enter.part];
    const n = p.kind === 'keys' ? p.keys.length : 0;
    const keys = ints(given.keys, s.enter.length).filter((k) => k >= 0 && k < n);
    if (keys.length) h.keys = keys;
  }
  for (const k of ['pages', 'range'] as const) {
    const from = given[k];
    if (!isObject(from)) continue;
    const kept: Record<string, number> = {};
    for (const p of s.parts) if (Number.isInteger(from[p.id])) kept[p.id] = from[p.id];
    if (k === 'pages' && Number.isInteger(from[MENU_ID])) kept[MENU_ID] = from[MENU_ID];
    if (Object.keys(kept).length) h[k] = kept;
  }
  return h;
}

/** What each target does now. */
export interface Reach {
  /** Targets a tap does something on. */
  live: Set<number>;
  /** Targets to mark as the next step. */
  next: Set<number>;
  /** Targets held or picked. */
  held: Set<number>;
  /** Targets that open the full game. */
  open: Set<number>;
  /** Targets that belong to some move, whether or not they can be tapped now. */
  used: Set<number>;
  /** Words that replace a target's own. */
  labels: Map<number, string>;
  ask?: string;
}

export function reach(s: MiniShown, h: MiniHeld): Reach {
  const r: Reach = {
    live: new Set(),
    next: new Set(),
    held: new Set(),
    open: new Set(),
    used: new Set(),
    labels: new Map(),
  };
  const path = h.path ?? [];
  for (const t of s.taps) for (const x of t.path) r.used.add(x);
  const taps = tapsOf(s, h);
  const list = choosing(s, h);
  const menu = list.length > 0;
  const at = opened(s, h);
  for (const x of at ?? path) r.held.add(x);
  const asked = (t: Tap) => t.asks?.[path.length - 1] || undefined;
  if (menu)
    r.ask = list.map((t) => asked(t) ?? (path.length === 1 ? t.ask : undefined)).find(Boolean);
  if (at) {
    for (const x of at) r.live.add(x);
    const inputs: Later[] = [
      ...s.picks,
      ...s.parts.flatMap((p) => (p.kind === 'choices' && p.range ? [p.range] : [])),
    ];
    r.ask = inputs.find((x) => x.ask && samePath(x.after, at))?.ask ?? 'Choose, then confirm';
  } else if (!menu) {
    for (const t of taps) {
      const deeper = path.length > 0 && along(t, path) && t.path.length > path.length;
      if (deeper) {
        const x = t.path[path.length];
        r.live.add(x);
        if (t.open && t.path.length === path.length + 1) r.open.add(x);
        else if (!t.unmarked) r.next.add(x);
        r.ask ??= asked(t) ?? t.ask;
        continue;
      }
      const x = t.path[0];
      // While something is held, only other things to pick up stay in reach.
      if (path.length && t.path.length === 1 && !t.into) continue;
      r.live.add(x);
      if (t.path.length === 1) {
        if (t.open) r.open.add(x);
        else if (!t.unmarked) r.next.add(x);
      }
    }
    for (const x of path) r.live.add(x);
  }
  const picked = pickedOf(s, h);
  for (const p of s.picks) {
    if (p.submit < MENU) r.used.add(p.submit);
    for (const t of p.from) r.used.add(t);
  }
  for (const p of picksNow(s, h)) {
    for (const t of p.from) {
      if (!menu) r.live.add(t);
      if (picked.includes(t)) r.held.add(t);
    }
    const m = pickMove(p, picked);
    if (m && !menu) {
      r.live.add(p.submit);
      if (m.label) r.labels.set(p.submit, m.label);
    }
  }
  const e = s.enter;
  const busy = menu || !!at;
  if (e) {
    const p = s.parts[e.part];
    const keys = h.keys ?? [];
    if (p.kind === 'keys')
      p.keys.forEach((k, i) => {
        const t = e.part * SPAN + i;
        r.used.add(t);
        if (e.once && keys.includes(i)) r.held.add(t);
        else if (!k.off && keys.length < e.length && !busy) r.live.add(t);
      });
    const submit = e.submit ?? CONTROL.enter;
    r.used.add(submit);
    if (keys.length >= e.min && !busy) r.live.add(submit);
    if (e.submit !== undefined && Array.isArray(e.label))
      r.labels.set(submit, enterLabel(e, keys.length));
  }
  const tool = toolOf(s, h);
  s.parts.forEach((p, i) => {
    if (p.kind === 'groups' && p.move) {
      const base = i * SPAN;
      const order = orderOf(p, h);
      const of = groupsOf(p);
      const held = path.length === 1 ? order.indexOf(path[0] - base) : -1;
      order.forEach((x, k) => {
        if (p.items[x].fixed) return;
        r.used.add(base + x);
        if (busy) return;
        if (held < 0 || k === held) r.live.add(base + x);
        else if (canSwap(p, of, held, k)) {
          r.live.add(base + x);
          r.next.add(base + x);
        }
      });
      if (held >= 0) r.ask = 'Choose what to swap it with';
      if (!busy && groupsMove(p, order)) r.live.add(CONTROL.range + i * 3 + 2);
      return;
    }
    if (p.kind !== 'choices' || !p.tool) return;
    p.items.forEach((c, k) => {
      const t = i * SPAN + k;
      r.used.add(t);
      if (c.id === tool) r.held.add(t);
      else if (!busy && !c.off) r.live.add(t);
    });
  });
  return r;
}

export interface Tapped {
  held: MiniHeld;
  move: Move | null;
}

function finish(s: MiniShown, h: MiniHeld, path: number[], hits: Tap[]): Tapped {
  const rest = leave(s, h);
  const all = distinct(hits);
  if (!all.length) return { held: rest, move: null };
  if (asks(all)) return { held: { ...rest, path }, move: null };
  return go(h, rest, path, all[0], false);
}

function go(h: MiniHeld, rest: MiniHeld, path: number[], t: Tap, forced: boolean): Tapped {
  if (!t.into) return { held: carry(h), move: t.move! };
  const { picked: _, ...kept } = rest;
  return { held: { ...kept, path: forced ? [...path, CONTROL.via] : path }, move: null };
}

/** What is kept of a selection after its move was refused, so it can be mended. */
export function mended(s: MiniShown, h: MiniHeld): MiniHeld {
  return h.keys || h.order || opened(s, h) ? h : carry(h);
}

/** What tapping `cell` does. */
export function tapMini(s: MiniShown, h: MiniHeld, cell: number | null): Tapped {
  const stay: Tapped = { held: h, move: null };
  if (cell === null) return stay;
  const path = h.path ?? [];
  const rest = leave(s, h);
  const done = (move: Move): Tapped => ({ held: carry(h), move });
  const C = CONTROL;

  if (cell === C.idle || cell === C.back) return { held: rest, move: null };
  const menu = choosing(s, h);
  if (menu.length) {
    if (cell === C.page || cell === C.page + 1) {
      const to = Math.max(0, (h.pages?.[MENU_ID] ?? 0) + (cell - C.page ? 1 : -1));
      return { held: { ...h, pages: { ...h.pages, [MENU_ID]: to } }, move: null };
    }
    const t = cell >= C.choose ? menu[cell - C.choose] : undefined;
    return t ? go(h, rest, path, t, true) : stay;
  }
  const at = opened(s, h);
  if (cell === C.via) {
    const t = wayIn(s, h);
    return t ? go(h, rest, path, t, true) : stay;
  }
  if (cell >= C.page && cell < C.page + 20) {
    const p = s.parts[(cell - C.page) >> 1];
    if (!p) return stay;
    const now = h.pages?.[p.id] ?? 0;
    const to = Math.max(0, now + ((cell - C.page) & 1 ? 1 : -1));
    return { held: { ...h, pages: { ...h.pages, [p.id]: to } }, move: null };
  }
  if (cell >= C.cycle && cell < C.cycle + 10) {
    const p = s.parts[cell - C.cycle];
    if (!p) return stay;
    const to = (h.pages?.[p.id] ?? 0) + 1;
    return { held: { ...h, pages: { ...h.pages, [p.id]: to } }, move: null };
  }
  if (cell >= C.jump && cell < C.jump + 20) {
    const i = (cell - C.jump) >> 1;
    const p = s.parts[i];
    if (p?.kind !== 'choices' || !p.range || !atHand(s, h, p.range)) return stay;
    const g = p.range;
    const top = g.min + Math.floor((g.max - g.min) / g.step) * g.step;
    const by = jumpOf(g) * ((cell - C.jump) & 1 ? 1 : -1);
    const to = Math.max(g.min, Math.min(top, rangeOf(s, h, i) + by));
    return { held: { ...h, range: { ...h.range, [p.id]: to } }, move: null };
  }
  if (cell >= C.range && cell < C.range + 30) {
    const i = Math.floor((cell - C.range) / 3);
    const p = s.parts[i];
    if (p?.kind === 'groups') {
      const m = at ? null : groupsMove(p, orderOf(p, h));
      return m ? done(m) : stay;
    }
    if (p?.kind !== 'choices' || !p.range || !atHand(s, h, p.range)) return stay;
    const now = rangeOf(s, h, i);
    const k = (cell - C.range) % 3;
    if (k === 2) return done(fillMove(p.range.move, now));
    const to = now + (k ? p.range.step : -p.range.step);
    if (to < p.range.min || to > p.range.max) return stay;
    return { held: { ...h, range: { ...h.range, [p.id]: to } }, move: null };
  }
  if (cell >= C.step && cell < C.idle) {
    const p = s.parts[Math.floor((cell - C.step) / STEPS)];
    if (p?.kind !== 'choices' || !p.range || !atHand(s, h, p.range)) return stay;
    const v = p.range.min + ((cell - C.step) % STEPS) * p.range.step;
    return v <= p.range.max ? done(fillMove(p.range.move, v)) : stay;
  }

  const picks = picksNow(s, h);
  const picked = pickedOf(s, h);
  const sub = picks.find((p) => p.submit === cell);
  if (at) {
    if (sub) {
      const m = pickMove(sub, picked);
      return m ? done(m.move) : stay;
    }
    const pick = picks.find((p) => p.from.includes(cell));
    if (pick) return { held: { ...h, picked: toggle(pick, picked, cell) }, move: null };
    return at.includes(cell) ? { held: rest, move: null } : stay;
  }

  const e = s.enter;
  const keys = h.keys ?? [];
  if (e) {
    if (cell === C.erase) return { held: { ...h, keys: keys.slice(0, -1) }, move: null };
    if (cell === C.clear) return { held: { ...h, keys: [] }, move: null };
    if (cell === (e.submit ?? C.enter))
      return keys.length >= e.min ? done(enterMove(s, e, keys)) : stay;
    if (Math.floor(cell / SPAN) === e.part) {
      const p = s.parts[e.part];
      const i = local(cell);
      if (p.kind !== 'keys' || !p.keys[i] || p.keys[i].off) return stay;
      if (keys.length >= e.length || (e.once && keys.includes(i))) return stay;
      const more = [...keys, i];
      if (e.auto && more.length === e.length) return done(enterMove(s, e, more));
      return { held: { ...h, keys: more }, move: null };
    }
  }

  if (sub) {
    const m = pickMove(sub, picked);
    return m ? done(m.move) : stay;
  }
  const on = partOf(s, cell);
  if (!on && cell !== C.menu) return stay;
  if (on?.kind === 'groups' && on.move) {
    const base = cell - local(cell);
    const order = orderOf(on, h).slice();
    const k = order.indexOf(local(cell));
    if (k < 0 || on.items[order[k]].fixed) return stay;
    const was = path.length === 1 ? order.indexOf(path[0] - base) : -1;
    if (was === k) return { held: rest, move: null };
    if (was < 0 || !canSwap(on, groupsOf(on), was, k))
      return { held: { ...rest, path: [cell] }, move: null };
    if (on.draft) return done(swapDraft(on, was, k)!);
    [order[was], order[k]] = [order[k], order[was]];
    return { held: { ...rest, order: { ...rest.order, [on.id]: order } }, move: null };
  }
  if (on?.kind === 'choices' && on.tool) {
    const c = on.items[local(cell)];
    return c && !c.off ? { held: { ...rest, tool: c.id }, move: null } : stay;
  }

  const pick = picks.find((p) => p.from.includes(cell));
  if (pick) return { held: { ...rest, picked: toggle(pick, picked, cell) }, move: null };

  const taps = tapsOf(s, h);
  const step = (next: number[]): Tapped | null => {
    const hits = taps.filter((t) => along(t, next));
    if (!hits.length) return null;
    if (hits.some((t) => t.path.length > next.length))
      return { held: { ...rest, path: next }, move: null };
    return finish(s, h, next, hits);
  };
  if (path.length) {
    const deeper = step([...path, cell]);
    if (deeper) return deeper;
    if (path.includes(cell)) return { held: rest, move: null };
    if (!taps.some((t) => t.path[0] === cell && (t.path.length > 1 || t.into)))
      return { held: rest, move: null };
  }
  return step([cell]) ?? stay;
}

/** Whether the view offers anything to do. */
export const offers = (s: MiniShown) =>
  !!(
    s.auto ||
    s.taps.length ||
    s.picks.length ||
    s.enter ||
    s.answers?.length ||
    s.parts.some((p) => (p.kind === 'choices' && p.range) || (p.kind === 'groups' && p.move))
  );

/**
 * Distinct moves a view offers outright. Moves that depend on free entry or
 * free picking are left out, since the rules may rightly refuse them.
 */
export function miniMoves(s: MiniShown): Move[] {
  const seen = new Map<string, Move>();
  const add = (m: Move | undefined) => m && !isDrafting(m) && seen.set(JSON.stringify(m), m);
  add(s.auto);
  for (const t of s.taps) if (t.path[0] !== MENU) add(t.move);
  for (const p of s.picks) for (const x of p.sets ?? []) add(pickMove(p, x.set)?.move);
  for (const p of s.parts)
    if (p.kind === 'choices' && p.range) add(fillMove(p.range.move, p.range.start));
    else if (p.kind === 'groups' && p.draft)
      add(
        groupsMove(
          p,
          p.items.map((_, i) => i),
        ) ?? undefined,
      );
  return [...seen.values()];
}

/** Side actions, which are checked but never played at random. */
export const sideMoves = (s: MiniShown): Move[] =>
  s.taps.flatMap((t) => (t.path[0] === MENU && t.move && !isDrafting(t.move) ? [t.move] : []));
