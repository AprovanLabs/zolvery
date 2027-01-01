// Finds on the full board what a mini view's moves touch.
import type { MiniAction, MiniDescription } from '../runtime/mini/describe';
import type { MiniFrame } from '../runtime/mini/layout';
import { byMention, byMove, nearTo, screenOf } from './near';
import { grouped, sameAs } from './same';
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

const GOES =
  /^(move|walk|step|slide|jump|hop|go|run|fly|sail|swim|drive|march|advance|leap|push|pull|shift|send)\b/i;

function travels(a: MiniAction, [from, to]: Target[]) {
  if (!to || from.kind !== to.kind || from.part !== to.part) return false;
  if (!TRAVEL.has(a.icon ?? '') || STAYS.test(a.label)) return false;
  if (from.kind === 'spot')
    return a.icon === 'attack' ? /\bto\b/i.test(a.label) : GOES.test(a.label);
  return from.kind === 'cell' && !!from.full;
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
  const sc = screenOf(seen, groups);
  const taken = new Set<number>();
  const sure = new Set<number>();
  const maps = parts.map((p) => {
    const m = sameAs(p, seen, groups);
    for (const t of m.keys()) sure.add(t);
    for (const i of m.values()) taken.add(i);
    return m;
  });
  // Boards claim their cells before looser parts look for names.
  const order = parts
    .map((_, i) => i)
    .sort((x, y) => +(parts[x].kind === 'choices') - +(parts[y].kind === 'choices'));
  for (const i of order) maps[i] = nearTo(parts[i], sc, maps[i], taken);
  const spot = (t: number) => maps[partOf(t)]?.get(t);
  const uses = new Map<number, number>();
  for (const a of desc.actions) for (const t of a.targets) uses.set(t, (uses.get(t) ?? 0) + 1);
  const starts = new Map<number, number>();
  for (const a of desc.actions)
    if (a.targets.length) starts.set(a.targets[0], (starts.get(a.targets[0]) ?? 0) + 1);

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
    if (a.kind === 'range') return null;
    const named = (): Found | null => {
      if (a.kind !== 'move' || set) return null;
      const i = byMove(a.label, sc);
      return i === null ? null : { at: [[i]] };
    };
    if (!list.length) return named();

    if (a.kind === 'enter') {
      // An entry has no one target, so the whole keypad stands for it.
      const first = spot(list[0]);
      if (first === undefined || list.some((t) => spot(t) === undefined)) return null;
      const g = seen.spots[first].group;
      const keys = seen.groups[g].kind === 'keys' ? groups[g] : [...maps[partOf(list[0])].values()];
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
        if (ends.every((i) => i !== undefined)) return { at: [ends as number[]] };
        // On screen the block may be a single control.
        const said = new Set(cells.map((c) => byMention(a.label, c.label, sc)));
        const [one] = said;
        return said.size === 1 && one !== null ? { at: [[one]] } : null;
      }
    }

    if (a.kind === 'move' && !set && list.length === 1 && !sure.has(list[0])) {
      // A control that says exactly what the move does beats a looser guess.
      const exact = named();
      if (exact) return exact;
    }

    const at: number[] = [];
    const used: Target[] = [];
    let missed = 0;
    for (const [n, t] of list.entries()) {
      const i = spot(t);
      if (i === undefined) {
        if (list.length === 1) {
          const t0 = by.get(t);
          const m = a.kind === 'move' && t0 ? byMention(a.label, t0.label, sc) : null;
          return m === null ? null : { at: [[m]] };
        }
        // A later step that many moves share, such as a confirming button, may
        // be left out when the first step alone tells this move apart.
        if (
          n > 0 &&
          !set &&
          (uses.get(t) ?? 0) >= 3 &&
          starts.get(list[0]) === 1 &&
          by.get(t)?.kind !== 'cell'
        ) {
          missed++;
          continue;
        }
        return null;
      }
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
    const go = !set && !missed && a.kind === 'move' && travels(a, used);
    return { at: at.map((i) => [i]), ...(go ? { travels: true } : {}) };
  };
}
export { type CardLook, cardsOf, type Look, looksOf } from './looks';
