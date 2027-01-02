// Finds and labels targets for crowded tables and maps.
import type { MiniTableCue, MiniTableThing } from '../../mini/areas/table';
import { cardName } from '../../play/cards';
import { type MiniShown, SPAN } from '../../runtime/mini/check';
import type { Coord, Coords } from '../coords';
import type { Found } from '../index';
import { IS, type Sighting, type Spot } from '../wire';
import type { LocateArea, LocateScene } from './types';

const MOST = 80;
const cueOf = (c: unknown) => (c && (c as MiniTableCue).things ? (c as MiniTableCue) : null);

/** The target of each thing a table's cues describe, */
export function tableTargets(s: MiniShown, cue: MiniTableCue): number[] {
  const first = Math.max(
    0,
    s.parts.findIndex((p) => p.kind !== 'stats'),
  );
  return cue.things.map((t, i) => first * SPAN + (t.at ?? i));
}

const low = (t: string) => t.toLowerCase().replace(/\s+/g, ' ').trim();
/** Whether `label` starts with `head` at the end of a word. */
const starts = (label: string, head: string) =>
  label.startsWith(head) && !/[\p{L}\p{N}]/u.test(label[head.length] ?? '');

/** The spot on screen of each thing that says how to find it. */
function spotsOf(cue: MiniTableCue, seen: Sighting): Map<number, number> {
  const labels = seen.spots.map((s) => low(s.label));
  const byId = new Map<string, number[]>();
  seen.spots.forEach((s, i) => {
    if (!s.id) return;
    const l = byId.get(s.id);
    if (l) l.push(i);
    else byId.set(s.id, [i]);
  });
  const inside = (i: number, outer: number) => {
    for (let k = seen.spots[i].within; k >= 0; k = seen.spots[k].within)
      if (k === outer) return true;
    return false;
  };
  const holds = new Set(seen.spots.map((s) => s.within));
  const taken = new Set<number>();
  const out = new Map<number, number>();
  const keyOf = (t: MiniTableThing) => {
    if (t.find) return t.find;
    const c = t.card ?? t.meld?.[0];
    // Some cards on screen carry only their name.
    return !c ? '' : byId.has(c) ? `#${c}` : cardName(c);
  };

  const seek = (t: MiniTableThing, i: number) => {
    const key = keyOf(t);
    if (!key) return;
    let all: number[];
    if (key[0] === '#') all = byId.get(key.slice(1)) ?? [];
    else {
      const head = low(key);
      all = [];
      labels.forEach((l, k) => {
        if (starts(l, head)) all.push(k);
      });
      const exact = all.filter((k) => labels[k] === head);
      if (exact.length) all = exact;
    }
    const outer = t.in === undefined ? undefined : out.get(t.in);
    // A holder drawn beside its things, such as a tab, doesn't narrow them.
    if (outer !== undefined && holds.has(outer)) all = all.filter((k) => inside(k, outer));
    const k = t.skip === undefined ? all.find((x) => !taken.has(x)) : all[t.skip];
    if (k === undefined) return;
    taken.add(k);
    out.set(i, k);
  };
  cue.things.forEach((t, i) => {
    if (t.in === undefined) seek(t, i);
  });
  cue.things.forEach((t, i) => {
    if (t.in !== undefined) seek(t, i);
  });
  return out;
}

const cache = new WeakMap<
  Sighting,
  { cue: MiniTableCue; at: Map<number, number>; by: Map<number, number> }
>();
function paired(s: LocateScene, cue: MiniTableCue) {
  const had = cache.get(s.seen);
  if (had?.cue === cue) return had;
  const targets = tableTargets(s.frame.shown, cue);
  const at = new Map<number, number>();
  for (const [i, k] of spotsOf(cue, s.seen)) at.set(targets[i], k);
  const by = new Map(targets.map((t, i) => [t, i]));
  const made = { cue, at, by };
  cache.set(s.seen, made);
  return made;
}

const wide = (t: string) => Math.max(16, 8 + 7 * t.length);

function placeOf(b: Spot, text: string, how: MiniTableCue['place']): Coord {
  const cx = b.x + b.w / 2;
  const w = wide(text);
  const at = (x: number, y: number): Coord => ({ text, x, y, at: 'in', tag: true });
  switch (how) {
    case 'above':
      return at(cx, b.y - 9);
    case 'below':
      return at(cx, b.y + b.h - Math.min(b.h * 0.06, 4));
    case 'inside':
      return at(b.x + Math.max(w / 2, b.w * 0.18), b.y + Math.max(8, b.h * 0.2));
    default:
      return at(b.x + w / 2 - 2, b.y + b.h - 6);
  }
}

export const table: LocateArea = {
  name: 'table',
  pair(s) {
    const cue = cueOf(s.cues);
    if (!cue) return null;
    const { at } = paired(s, cue);
    return at.size ? new Map(at) : null;
  },
  find(s, a, targets, set): Found | null | undefined {
    const cue = cueOf(s.cues);
    if (!cue || !targets.length) return undefined;
    const { at, by } = paired(s, cue);
    if (!targets.every((t) => by.has(t))) return undefined;
    const things = targets.map((t) => cue.things[by.get(t)!]);
    if (!things.some((t) => t.find || t.card || t.meld)) return undefined;
    const spots: number[] = [];
    let missed = false;
    targets.forEach((t, n) => {
      const holder = things[n].in;
      const k =
        at.get(t) ??
        (holder === undefined ? undefined : at.get(tableTargets(s.frame.shown, cue)[holder]));
      if (k === undefined) missed = true;
      else if (!spots.includes(k)) spots.push(k);
    });
    if (!spots.length) return null;
    // Of several offers, the numbered thing tells them apart best.
    if (cue.either && spots.length === 2 && things[0].n === undefined && things[1].n !== undefined)
      spots.reverse();
    const travels =
      !set &&
      !cue.pairs &&
      spots.length === 2 &&
      !missed &&
      ['move', 'attack'].includes(a.icon ?? '');
    return {
      at: spots.slice(0, 6).map((k) => [k]),
      ...(travels ? { travels: true } : {}),
      ...(missed || spots.length > 6 ? { partial: true } : {}),
    };
  },
  labels(c) {
    const cue = cueOf(c);
    return !!cue?.things.some((t) => t.n !== undefined);
  },
  coords(s, base): Coords | null {
    const cue = cueOf(s.cues);
    if (!cue) return null;
    const { at } = paired(s, cue);
    const targets = tableTargets(s.frame.shown, cue);
    const labels: Coord[] = [];
    const held: number[] = [];
    let need = 0;
    cue.things.forEach((t, i) => {
      if (t.n === undefined || labels.length >= MOST) return;
      const text = `${t.n}`;
      const k = at.get(targets[i]) ?? s.spot(targets[i]);
      if (k === undefined) return;
      const b = s.seen.spots[k];
      const c = placeOf(b, text, cue.place);
      const half = wide(text) / 2;
      c.x = Math.round(Math.min(s.seen.w - half, Math.max(half, c.x)));
      if (c.y < 9) need = Math.max(need, Math.ceil(9 - c.y));
      c.y = Math.round(c.y);
      labels.push(c);
      held.push(k);
    });
    if (!labels.length) return null;
    const live = held.filter((k) => s.seen.spots[k].is & IS.live);
    const ends = live.length ? live : held;
    return {
      labels,
      need: { left: 0, top: need, right: 0, bottom: 0 },
      anchors: [...new Set([ends[0], ends[ends.length - 1]])],
      light: base.light,
    };
  },
};
