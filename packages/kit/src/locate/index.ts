// Finds on the full board what a mini view's moves touch.
import type { MiniAction, MiniDescription } from '../runtime/mini/describe';
import type { MiniFrame } from '../runtime/mini/layout';
import type { LocateScene } from './areas';
import { areasOf, safely } from './areas/use';
import { byMention, byMove, byTool, nearTo, screenOf } from './near';
import { type Run, runsOf } from './runs';
import { grouped, sameAs } from './same';
import { byOpening } from './shared';
import { partOf, type Target, targetsOf } from './targets';
import type { Sighting } from './wire';

export * from './bridge';

/** Where a move shows on screen. */
export interface Found {
  /** One outline per target, in order. Several spots in one are outlined together. */
  at: number[][];
  /** Whether a piece travels from the first to the second. */
  travels?: boolean;
  /** Whether the outline leaves out part of what the move does. */
  partial?: boolean;
}

/**
 * Finds where one action shows, or null when unsure. `set` marks targets
 * picked together, and `goes` says whether a piece travels along them.
 */
export type Locate = (
  a: MiniAction,
  targets: number[],
  set?: boolean,
  goes?: boolean,
) => Found | null;

/** Most targets of one move worth outlining. */
const MOST = 6;

const TRAVEL = new Set(['move', 'up', 'down', 'left', 'right', 'attack']);
const STAYS =
  /^(pair|match|swap|exchange|trade|hide|choose|pick|select|mark|connect|join|link|build|shoot|fire|hit|aim|remove|keep)\b/i;
/** Names a stretch of the board, such as "rows 1 to 3". */
const STRETCH = /\b(rows|columns|cols)\s+\d+\s*(to|-|–|through)\s*\d+/i;

const GOES =
  /^(move|walk|step|slide|jump|hop|go|run|fly|sail|swim|drive|march|advance|leap|push|pull|shift|send)\b/i;

/** Names both ends of a move, or the way it takes. */
const ENDS =
  /\b(?:from|on|at)\s+(?:[\w'’]+\s+){0,2}?(?:[a-t]?\d{1,2})\b.*\b(?:to|onto|into)\b|\bby (?:the|way of)\b|\bvia\b/i;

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

/** Pairs the targets of one moment with what the frame shows. */
export function pairUp(frame: MiniFrame, desc: MiniDescription, seen: Sighting) {
  const parts = targetsOf(frame.shown, desc);
  // An answer may turn out to touch anything on the board.
  if (frame.shown.answers?.some((a) => a.resolves))
    for (const p of parts) for (const t of p.targets) t.live = true;
  const groups = grouped(seen);
  const by = new Map<number, Target>();
  for (const p of parts) for (const t of p.targets) by.set(t.t, t);
  const sc = screenOf(seen, groups);
  const taken = new Set<number>();
  const sure = new Set<number>();
  const maps: Map<number, number>[] = parts.map(() => new Map());
  const spans = new Map<number, Run>();
  const spot = (t: number) => maps[partOf(t)]?.get(t) ?? spans.get(t)?.spots[0];
  const areas = areasOf(desc.cues ?? frame.shown.cues).map(([area, cues]) => ({
    area,
    scene: { frame, desc, seen, cues, spot } as LocateScene,
  }));
  for (const { area, scene } of areas)
    for (const [t, i] of safely<Iterable<[number, number]>>(() => area.pair?.(scene) ?? [], [])) {
      if (!by.has(t) || !seen.spots[i]) continue;
      maps[partOf(t)].set(t, i);
      sure.add(t);
      taken.add(i);
    }
  parts.forEach((p, k) => {
    const m = sameAs(p, seen, groups);
    if (maps[k].size) {
      for (const [t, i] of m) if (maps[k].has(t) || taken.has(i)) m.delete(t);
      for (const [t, i] of maps[k]) m.set(t, i);
    }
    maps[k] = m;
    for (const t of m.keys()) sure.add(t);
    for (const i of m.values()) taken.add(i);
  });
  // Boards claim their cells before looser parts look for names.
  const order = parts
    .map((_, i) => i)
    .sort((x, y) => +(parts[x].kind === 'choices') - +(parts[y].kind === 'choices'));
  const runs = runsOf(seen, groups);
  for (const i of order) {
    const part = parts[i];
    if (runs.any && part.kind === 'scene') {
      for (const t of part.targets) {
        const r = areas.length && maps[i].has(t.t) ? null : runs.of(t);
        if (r) spans.set(t.t, r);
      }
    }
    const rest = spans.size
      ? { ...part, targets: part.targets.filter((t) => !spans.has(t.t)) }
      : part;
    maps[i] = nearTo(rest, sc, maps[i], taken);
  }
  return { parts, groups, by, sc, sure, maps, runs, spans, spot, areas };
}

const tips = (r: Run) => [r.spots[0], r.spots[r.spots.length - 1]];

/** Prepares to find the actions of one moment in what the frame shows. */
export function locate(frame: MiniFrame, desc: MiniDescription, seen: Sighting): Locate {
  const { parts, groups, by, sc, sure, maps, runs, spans, spot, areas } = pairUp(frame, desc, seen);
  const uses = new Map<number, number>();
  for (const a of desc.actions) for (const t of a.targets) uses.set(t, (uses.get(t) ?? 0) + 1);
  const starts = new Map<number, number>();
  for (const a of desc.actions)
    if (a.targets.length) starts.set(a.targets[0], (starts.get(a.targets[0]) ?? 0) + 1);
  const paths = new Map<string, number>();
  for (const a of desc.actions)
    if (a.kind === 'move' && a.targets.length)
      paths.set(a.targets.join(), (paths.get(a.targets.join()) ?? 0) + 1);
  // Moves over the same targets may each finish on a control of their own.
  let finishers: Map<MiniAction, number> | undefined;
  const finisherOf = (a: MiniAction) => {
    if (!finishers) {
      finishers = new Map();
      const kin = new Map<string, MiniAction[]>();
      for (const x of desc.actions) {
        const k = x.targets.join();
        if (x.kind === 'move' && (paths.get(k) ?? 0) > 1) kin.set(k, [...(kin.get(k) ?? []), x]);
      }
      const taken = new Set(maps.flatMap((m) => [...m.values()]));
      for (const l of kin.values())
        byOpening(
          l.map((x) => x.label),
          sc,
          taken,
        )?.forEach((i, n) => {
          finishers!.set(l[n], i);
        });
    }
    return finishers.get(a);
  };
  // One key doesn't show the word it stands for.
  const hidesWord = (a: MiniAction) => {
    const t = by.get(a.targets[0]);
    return (
      t?.kind === 'key' &&
      !a.label
        .toLowerCase()
        .split(/[^\p{L}\d]+/u)
        .includes(t.label.toLowerCase())
    );
  };
  // Pointing at what several moves touch alike doesn't say which one is meant.
  const partial = (a: MiniAction, set?: boolean) =>
    !set &&
    a.kind === 'move' &&
    ((paths.get(a.targets.join()) ?? 0) > 1 ||
      (a.targets.length === 1 &&
        ((TRAVEL.has(a.icon ?? '') && ENDS.test(a.label)) || hidesWord(a))))
      ? { partial: true }
      : {};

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

  // A control that several moves would press tells none of them apart.
  const tools = new Map<number, number>();
  const toolOf = new Map<MiniAction, number>();
  for (const a of desc.actions) {
    if (a.kind !== 'move' || a.targets.length) continue;
    const i = byMove(a.label, sc) ?? byTool(a.label, a.aliases ?? [], sc);
    if (i === null) continue;
    toolOf.set(a, i);
    tools.set(i, (tools.get(i) ?? 0) + 1);
  }

  const find = (a: MiniAction, targets: number[], set?: boolean): Found | null => {
    const list = [...new Set(targets)];
    if (a.kind === 'range') return null;
    const named = (): Found | null => {
      if (a.kind !== 'move' || set) return null;
      const i = byMove(a.label, sc);
      return i === null ? null : { at: [[i]] };
    };
    /** The run of cells a move names, when it has no target of its own. */
    const run = (): Found | null => {
      const r = a.kind === 'move' && !set ? runs.in(a.label) : null;
      return r ? { at: [tips(r)] } : null;
    };
    if (!list.length) {
      const exact = named();
      if (exact || a.kind !== 'move' || set) return exact;
      const i = toolOf.get(a);
      if (i !== undefined && tools.get(i) === 1) return { at: [[i]] };
      return run();
    }

    if (a.kind === 'enter') {
      const into = runs.in(a.label);
      if (into) return { at: [tips(into)] };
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
        if (ends.every((i) => i !== undefined))
          return { at: [ends as number[]], ...partial(a, set) };
        // On screen the block may be a single control.
        const said = new Set(cells.map((c) => byMention(a.label, c.label, sc)));
        const [one] = said;
        return said.size === 1 && one !== null ? { at: [[one]], ...partial(a, set) } : null;
      }
    }

    if (a.kind === 'move' && !set && list.length === 1 && !sure.has(list[0])) {
      // A control that says exactly what the move does beats a looser guess.
      const exact = named();
      if (exact) return { ...exact, ...partial(a, set) };
    }

    const at: number[] = [];
    const used: Target[] = [];
    const box = (n: number) => {
      const r = spans.get(used[n].t);
      return r ? tips(r) : [at[n]];
    };
    let missed = 0;
    for (const [n, t] of list.entries()) {
      const i = spot(t);
      if (i === undefined) {
        if (list.length === 1) {
          const t0 = by.get(t);
          const m = a.kind === 'move' && t0 ? byMention(a.label, t0.label, sc) : null;
          if (m !== null) return { at: [[m]], ...partial(a, set) };
          // One of many entries behind a single button.
          return (starts.get(t) ?? 0) > 1 ? run() : null;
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
        // So may a later step that only shows once the first is taken, when
        // the first is a card in hand or the step is a bare button.
        const later = by.get(t);
        if (
          n > 0 &&
          !set &&
          a.kind === 'move' &&
          later?.kind === 'spot' &&
          !later.first &&
          used.length &&
          (parts[used[0].part].kind === 'hand' || later.guessed)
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
      return { at: [at], ...partial(a, set) };
    const last = !set && !missed && list.length < MOST ? finisherOf(a) : undefined;
    if (last !== undefined && !at.includes(last) && at.length === list.length)
      return { at: [...at.map((_, n) => box(n)), [last]] };
    const go = !set && !missed && a.kind === 'move' && travels(a, used);
    // Several targets drawn as one thing hide all but that thing.
    const merged = !set && list.length > 1 && at.length === 1;
    return {
      at: at.map((_, n) => box(n)),
      ...(go ? { travels: true } : {}),
      ...(missed || merged ? { partial: true } : partial(a, set)),
    };
  };
  return (a, targets, set, goes) => {
    for (const { area, scene } of areas) {
      const f = safely(() => area.find?.(scene, a, targets, !!set), undefined);
      if (f !== undefined) return f;
    }
    const list = [...new Set(targets)];
    if (goes && list.length >= 2) {
      const at = list.map(spot);
      const [from, to] = [at[0], at[at.length - 1]];
      if (from === undefined || to === undefined || from === to) return null;
      const between = at.slice(1, -1).filter((i): i is number => i !== undefined);
      return { at: [from, to, ...between.slice(0, MOST - 2)].map((i) => [i]), travels: true };
    }
    const f = find(a, targets, set);
    if (f && goes === false) delete f.travels;
    return f;
  };
}
export { tableTargets } from './areas/table';
export {
  type Coord,
  type CoordMemory,
  type Coords,
  coordMemory,
  coordsOf,
  type Edges,
  mayHaveCoords,
} from './coords';
export { type CardLook, cardsOf, type Look, looksOf } from './looks';
