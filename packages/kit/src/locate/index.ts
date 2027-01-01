// Finds on the full board what a mini view's moves touch.
import type { MiniAction, MiniDescription } from '../runtime/mini/describe';
import type { MiniFrame } from '../runtime/mini/layout';
import { grouped, type Mapping, sameAs } from './same';
import { partOf, type Target, targetsOf } from './targets';
import type { Sighting } from './wire';

export * from './bridge';

/** Where a move shows on screen. */
export interface Found {
  /** One outline per target, in order. Several spots in one are outlined together. */
  at: number[][];
  /** Whether a piece travels from the first to the second. */
  travels?: boolean;
}

/** Finds where one action shows, or null when unsure. `set` marks targets picked together. */
export type Locate = (a: MiniAction, targets: number[], set?: boolean) => Found | null;

/** Most targets of one move worth outlining. */
const MOST = 6;

const TRAVEL = new Set(['move', 'up', 'down', 'left', 'right', 'attack']);
const STAYS =
  /^(pair|match|swap|exchange|trade|hide|choose|pick|select|mark|connect|join|link|build|shoot|fire|hit|aim|remove|keep)\b/i;
/** Names a stretch of the board, such as "rows 1 to 3". */
const STRETCH = /\b(rows|columns|cols)\s+\d+\s*(to|-|–|through)\s*\d+/i;

function travels(a: MiniAction, [from, to]: Target[]) {
  if (!to || from.kind !== 'cell' || to.kind !== 'cell' || from.part !== to.part) return false;
  return !!from.full && TRAVEL.has(a.icon ?? '') && !STAYS.test(a.label);
}

/** The two farthest apart of some cells, which bound them all. */
function corners(cells: Target[]): Target[] {
  const by = (f: (t: Target) => number) => cells.reduce((m, t) => (f(t) < f(m) ? t : m));
  const sum = (t: Target) => t.rc![0] + t.rc![1];
  return [by(sum), by((t) => -sum(t))];
}

/** Prepares to find the actions of one moment in what the frame shows. */
export function locate(frame: MiniFrame, desc: MiniDescription, seen: Sighting): Locate {
  const parts = targetsOf(frame.shown, desc);
  const groups = grouped(seen);
  const by = new Map<number, Target>();
  for (const p of parts) for (const t of p.targets) by.set(t.t, t);
  const maps = new Map<number, Mapping>();
  const mapOf = (i: number) => {
    let m = maps.get(i);
    if (!m) {
      m = parts[i] ? sameAs(parts[i], seen, groups) : new Map();
      maps.set(i, m);
    }
    return m;
  };
  const spot = (t: number) => mapOf(partOf(t)).get(t);

  // Cells that all make the same move, such as a column pieces drop into.
  let alike: Map<string, Set<number>> | undefined;
  const alikeOf = (a: MiniAction, t: number) => {
    if (!alike) {
      alike = new Map();
      for (const tap of frame.shown.taps) {
        if (!tap.move || tap.path.length !== 1) continue;
        const k = JSON.stringify(tap.move);
        alike.set(k, (alike.get(k) ?? new Set()).add(tap.path[0]));
      }
    }
    const all = [...(alike.get(JSON.stringify(a.move)) ?? [])];
    return all.filter((x) => partOf(x) === partOf(t));
  };

  return (a, targets, set) => {
    const list = [...new Set(targets)];
    if (!list.length || a.kind === 'range') return null;

    if (a.kind === 'enter') {
      // An entry has no one target, so the whole keypad stands for it.
      const keys = groups[seen.spots[spot(list[0]) ?? -1]?.group ?? -1];
      if (!keys || list.some((t) => spot(t) === undefined)) return null;
      const edge = (f: (i: number) => number) => keys.reduce((m, i) => (f(i) < f(m) ? i : m));
      const s = seen.spots;
      const ends = [
        edge((i) => s[i].x),
        edge((i) => -(s[i].x + s[i].w)),
        edge((i) => s[i].y),
        edge((i) => -(s[i].y + s[i].h)),
      ];
      return { at: [[...new Set(ends)]] };
    }
    if (list.length > MOST) return null;

    if (a.kind === 'move' && list.length === 1 && by.get(list[0])?.rc) {
      const cells = alikeOf(a, list[0]).flatMap((t) => by.get(t) ?? []);
      if (cells.length > 1) {
        const rows = new Set(cells.map((c) => c.rc![0])).size;
        const cols = new Set(cells.map((c) => c.rc![1])).size;
        const board = parts[cells[0].part].targets.length;
        // Only a filled block, and not most of the board, is one thing to point at.
        if (rows * cols !== cells.length || cells.length > board / 2) return null;
        const ends = corners(cells).map((c) => spot(c.t));
        return ends.every((i) => i !== undefined) ? { at: [ends as number[]] } : null;
      }
    }

    const at: number[] = [];
    const used: Target[] = [];
    for (const t of list) {
      const i = spot(t);
      if (i === undefined) return null;
      if (at.includes(i)) continue;
      at.push(i);
      used.push(by.get(t)!);
    }
    if (
      !set &&
      at.length === 2 &&
      used[0].rc &&
      used[0].part === used[1].part &&
      STRETCH.test(a.label)
    )
      return { at: [at] };
    const go = !set && a.kind === 'move' && travels(a, used);
    return { at: at.map((i) => [i]), ...(go ? { travels: true } : {}) };
  };
}
