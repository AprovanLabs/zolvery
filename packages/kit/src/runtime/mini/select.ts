// Turns taps on a mini view into moves, keeping half-made selections between them.
import type { Json, Move } from '../../api';
import { isInt, isObject } from '../check';
import {
  type Enter,
  fillMove,
  type MiniShown,
  type Part,
  type Pick,
  SPAN,
  type Tap,
} from './check';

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
}

/** Numbers of the controls the platform adds. */
export const CONTROL = {
  idle: 9999,
  back: 9000,
  erase: 9001,
  clear: 9002,
  enter: 9003,
  /** One for each of the moves offered under the same taps. */
  choose: 9100,
  /** Two for each part: the page before and the page after. */
  page: 9200,
  /** Three for each part: less, more, and submit. */
  range: 9300,
  /** One for each part: the next page, or the first after the last. */
  cycle: 9240,
  /** One for each step of a short range. */
  step: 9400,
} as const;
export const STEPS = 12;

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
  return h?.tool ? { tool: h.tool } : {};
}

const tapsOf = (s: MiniShown, h: MiniHeld) => {
  const tool = toolOf(s, h);
  return s.taps.filter((t) => t.tool === undefined || t.tool === tool);
};
const along = (t: Tap, path: readonly number[]) => path.every((x, i) => t.path[i] === x);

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
  let label: string | undefined;
  let a11y: Pick['a11y'];
  if (p.sets) {
    const hit = p.sets.find((x) => sameSet(x.set, mine));
    a11y = hit?.a11y;
    if (!hit) return null;
    if (hit.move) return { move: hit.move, label: hit.label, a11y };
    label = hit.label;
  } else if (mine.length < p.min || mine.length > p.max) return null;
  if (!p.move) return null;
  const values = mine.map((t) => (p.values ? p.values[p.from.indexOf(t)] : local(t)));
  return { move: fillMove(p.move, values), label, a11y };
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

export const pickedOf = (s: MiniShown, h: MiniHeld): number[] =>
  h.picked ?? [...new Set(s.picks.flatMap((p) => p.start))];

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

/** The moves that share the taps made so far, when the player must choose among them. */
export function choosing(s: MiniShown, h: MiniHeld): Tap[] {
  const path = h.path ?? [];
  if (!path.length) return [];
  const on = tapsOf(s, h).filter((t) => along(t, path));
  if (on.some((t) => t.path.length > path.length)) return [];
  const hits = distinct(on);
  return hits.length > 1 && hits.every((t) => t.label) ? hits : [];
}

function distinct(hits: readonly Tap[]): Tap[] {
  const seen = new Map<string, Tap>();
  for (const t of hits) {
    const k = JSON.stringify(t.move);
    if (t.move && !seen.has(k)) seen.set(k, t);
  }
  return [...seen.values()];
}

const ints = (v: unknown, most: number) =>
  Array.isArray(v) ? v.filter((x) => Number.isInteger(x)).slice(0, most) : [];

/** Drops whatever of a carried selection no longer applies. */
export function settleHeld(s: MiniShown, given: unknown): MiniHeld {
  if (!isObject(given)) return {};
  const h: MiniHeld = {};
  if (typeof given.tool === 'string') h.tool = given.tool;
  const path = ints(given.path, 8);
  if (path.length) {
    const on = tapsOf(s, h).filter((t) => along(t, path));
    h.path = path;
    if (!on.some((t) => t.path.length > path.length) && !choosing(s, h).length) delete h.path;
  }
  if (Array.isArray(given.picked) && s.picks.length)
    h.picked = ints(given.picked, 100).filter((t) => s.picks.some((p) => p.from.includes(t)));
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
  const menu = choosing(s, h).length > 0;
  for (const x of path) r.held.add(x);
  if (!menu) {
    for (const t of taps) {
      const deeper = path.length > 0 && along(t, path) && t.path.length > path.length;
      if (deeper) {
        const x = t.path[path.length];
        r.live.add(x);
        if (t.open && t.path.length === path.length + 1) r.open.add(x);
        else if (!t.unmarked) r.next.add(x);
        if (t.ask) r.ask ??= t.ask;
        continue;
      }
      const x = t.path[0];
      // While something is held, only other things to pick up stay in reach.
      if (path.length && t.path.length === 1) continue;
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
    r.used.add(p.submit);
    for (const t of p.from) {
      r.used.add(t);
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
  if (e) {
    const p = s.parts[e.part];
    const keys = h.keys ?? [];
    if (p.kind === 'keys')
      p.keys.forEach((k, i) => {
        const t = e.part * SPAN + i;
        r.used.add(t);
        if (e.once && keys.includes(i)) r.held.add(t);
        else if (!k.off && keys.length < e.length && !menu) r.live.add(t);
      });
    const submit = e.submit ?? CONTROL.enter;
    r.used.add(submit);
    if (keys.length >= e.min && !menu) r.live.add(submit);
    if (e.submit !== undefined && Array.isArray(e.label))
      r.labels.set(submit, enterLabel(e, keys.length));
  }
  const tool = toolOf(s, h);
  s.parts.forEach((p, i) => {
    if (p.kind !== 'choices' || !p.tool) return;
    p.items.forEach((c, k) => {
      const t = i * SPAN + k;
      r.used.add(t);
      if (c.id === tool) r.held.add(t);
      else if (!menu && !c.off) r.live.add(t);
    });
  });
  return r;
}

export interface Tapped {
  held: MiniHeld;
  move: Move | null;
}

function finish(h: MiniHeld, path: number[], hits: Tap[]): Tapped {
  const { path: _, ...rest } = h;
  const all = distinct(hits);
  if (!all.length) return { held: rest, move: null };
  if (all.length > 1 && all.every((t) => t.label)) return { held: { ...rest, path }, move: null };
  return { held: carry(h), move: all[0].move! };
}

/** What tapping `cell` does. */
export function tapMini(s: MiniShown, h: MiniHeld, cell: number | null): Tapped {
  const stay: Tapped = { held: h, move: null };
  if (cell === null) return stay;
  const { path = [], ...rest } = h;
  const done = (move: Move): Tapped => ({ held: carry(h), move });
  const C = CONTROL;

  if (cell === C.idle || cell === C.back) return { held: rest, move: null };
  const menu = choosing(s, h);
  if (menu.length) {
    const t = menu[cell - C.choose];
    return t?.move ? done(t.move) : stay;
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
  if (cell >= C.range && cell < C.range + 30) {
    const i = Math.floor((cell - C.range) / 3);
    const p = s.parts[i];
    if (p?.kind !== 'choices' || !p.range) return stay;
    const now = rangeOf(s, h, i);
    const k = (cell - C.range) % 3;
    if (k === 2) return done(fillMove(p.range.move, now));
    const to = now + (k ? p.range.step : -p.range.step);
    if (to < p.range.min || to > p.range.max) return stay;
    return { held: { ...h, range: { ...h.range, [p.id]: to } }, move: null };
  }
  if (cell >= C.step && cell < C.idle) {
    const p = s.parts[Math.floor((cell - C.step) / STEPS)];
    if (p?.kind !== 'choices' || !p.range) return stay;
    const v = p.range.min + ((cell - C.step) % STEPS) * p.range.step;
    return v <= p.range.max ? done(fillMove(p.range.move, v)) : stay;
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

  const on = partOf(s, cell);
  if (!on) return stay;
  if (on.kind === 'choices' && on.tool) {
    const c = on.items[local(cell)];
    return c && !c.off ? { held: { ...rest, tool: c.id }, move: null } : stay;
  }

  const picked = pickedOf(s, h);
  const sub = s.picks.find((p) => p.submit === cell);
  if (sub) {
    const m = pickMove(sub, picked);
    return m ? done(m.move) : stay;
  }
  const pick = s.picks.find((p) => p.from.includes(cell));
  if (pick) return { held: { ...rest, picked: toggle(pick, picked, cell) }, move: null };

  const taps = tapsOf(s, h);
  const go = (next: number[]): Tapped | null => {
    const hits = taps.filter((t) => along(t, next));
    if (!hits.length) return null;
    if (hits.some((t) => t.path.length > next.length))
      return { held: { ...rest, path: next }, move: null };
    return finish(h, next, hits);
  };
  if (path.length) {
    const deeper = go([...path, cell]);
    if (deeper) return deeper;
    if (path.includes(cell)) return { held: rest, move: null };
    if (!taps.some((t) => t.path[0] === cell && t.path.length > 1))
      return { held: rest, move: null };
  }
  return go([cell]) ?? stay;
}

/** Whether the view offers anything to do. */
export const offers = (s: MiniShown) =>
  !!(
    s.auto ||
    s.taps.length ||
    s.picks.length ||
    s.enter ||
    s.parts.some((p) => p.kind === 'choices' && p.range)
  );

/**
 * Distinct moves a view offers outright. Moves that depend on free entry or
 * free picking are left out, since the rules may rightly refuse them.
 */
export function miniMoves(s: MiniShown): Move[] {
  const seen = new Map<string, Move>();
  const add = (m: Move | undefined) => m && seen.set(JSON.stringify(m), m);
  add(s.auto);
  for (const t of s.taps) add(t.move);
  for (const p of s.picks) for (const x of p.sets ?? []) add(pickMove(p, x.set)?.move);
  for (const p of s.parts)
    if (p.kind === 'choices' && p.range) add(fillMove(p.range.move, p.range.start));
  return [...seen.values()];
}
