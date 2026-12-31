import {
  SUPPLY,
  type SupplyBatch,
  type SupplyDraft,
  type SupplyGame,
  type SupplyItem,
  type SupplyState,
} from 'zolvery/platform';
import { plural } from '../app/format';

/** Splits a batch into parts small enough to send. */
export function parts(b: SupplyBatch): SupplyBatch[] {
  const out: SupplyBatch[] = [];
  let items: SupplyDraft[] = [];
  let size = 0;
  const flush = () => {
    if (items.length) out.push({ ...b, items });
    items = [];
    size = 0;
  };
  for (const d of b.items) {
    const n = new TextEncoder().encode(JSON.stringify(d)).length;
    // Keep whole days together, and each request short.
    if (
      items.length &&
      items.length % b.per === 0 &&
      (items.length + b.per > 60 || size + n > SUPPLY.bodyBytes / 2)
    )
      flush();
    items.push(d);
    size += n;
  }
  flush();
  return out;
}

export const left = (g: SupplyGame) =>
  g.ahead ? `${plural(g.ahead, 'day')} scheduled` : 'Nothing scheduled';

export const LEVEL = ['', 'Easy', 'Medium', 'Hard'];
export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** How many items a reviewer can take at a time. */
export const SIZES = [25, 50, 100, SUPPLY.decide];
export const SIZE = 50;
/** Most items of one queue the page holds. The rest follow as these are decided. */
export const HELD = 4000;

/** Splits ids into as many decisions as they need. */
export function chunks(ids: readonly number[]): number[][] {
  const out: number[][] = [];
  for (let i = 0; i < ids.length; i += SUPPLY.decide) out.push(ids.slice(i, i + SUPPLY.decide));
  return out;
}

export interface Filter {
  q: string;
  group: string;
  level: number;
  batch: string;
}
export const ANY: Filter = { q: '', group: '', level: 0, batch: '' };
export const filtering = (f: Filter) => !!(f.q.trim() || f.group || f.level || f.batch);

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** The items that match every word searched for and every chosen filter. */
export function matching(items: readonly SupplyItem[], f: Filter): SupplyItem[] {
  if (!filtering(f)) return [...items];
  const words = fold(f.q).split(/\s+/).filter(Boolean);
  return items.filter((i) => {
    if (f.group && i.group !== f.group) return false;
    if (f.level && i.level !== f.level) return false;
    if (f.batch && i.batch !== f.batch) return false;
    if (!words.length) return true;
    const text = fold(`${i.ask} ${i.answer} ${i.detail ?? ''} ${i.group ?? ''}`);
    return words.every((w) => text.includes(w));
  });
}

/** Each distinct value with how often it occurs, by name. */
export function tally(items: readonly SupplyItem[], of: (i: SupplyItem) => string | undefined) {
  const n = new Map<string, number>();
  for (const i of items) {
    const v = of(i);
    if (v) n.set(v, (n.get(v) ?? 0) + 1);
  }
  return [...n].sort(([a], [b]) => a.localeCompare(b));
}

/** Adds items to a queue in the order the server lists them, each once. */
export function merge(
  held: readonly SupplyItem[],
  more: readonly SupplyItem[],
  state: SupplyState,
): SupplyItem[] {
  const all = new Map(held.map((i) => [i.id, i]));
  for (const i of more) all.set(i.id, i);
  const way = state === 'rejected' ? -1 : 1;
  return [...all.values()].sort((a, b) => way * (a.id - b.id));
}

/** Marks or clears `id`, or with `from` every item between the two. */
export function mark(
  marked: ReadonlySet<number>,
  ids: readonly number[],
  id: number,
  from?: number | null,
): Set<number> {
  const next = new Set(marked);
  const on = !marked.has(id);
  const a = from == null ? -1 : ids.indexOf(from);
  const b = ids.indexOf(id);
  const span = a < 0 || b < 0 ? [id] : ids.slice(Math.min(a, b), Math.max(a, b) + 1);
  for (const i of span) {
    if (on) next.add(i);
    else next.delete(i);
  }
  return next;
}

/** Where the page that starts at `at` really starts once items left the queue. */
export function settle(at: number, total: number, size: number) {
  if (at < total) return Math.max(0, at);
  return Math.max(0, Math.floor((total - 1) / size) * size);
}

/** "Approve 24, reject 1" */
export function verdict(kept: number, out: number) {
  const n = (v: number) => v.toLocaleString();
  if (!kept) return `Reject ${n(out)}`;
  return `Approve ${n(kept)}${out ? `, reject ${n(out)}` : ''}`;
}
