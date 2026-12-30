// A position seen by the seat to move: 26 counts. Index 25 is that seat's
// bar, 24 down to 1 are the points in the direction of travel, and 0 holds
// the checkers borne off. The seat's own checkers are positive and the
// opponent's negative. The opponent's bar is whatever is missing.

import { without } from 'zolvery';

export const OFF = 0;
export const BAR = 25;
export const CHECKERS = 15;

/** One die played: [from, to, die], in the mover's numbering. */
export type Hop = [from: number, to: number, die: number];

/** Checkers on each point for one seat, in its own numbering. */
export function opening(): number[] {
  const side = Array<number>(26).fill(0);
  side[24] = 2;
  side[13] = 5;
  side[8] = 3;
  side[6] = 5;
  return side;
}

/** Combines both sides into the position `seat` sees. */
export function see(sides: number[][], seat: number): number[] {
  const mine = sides[seat];
  const theirs = sides[1 - seat];
  const pos = mine.slice();
  for (let i = 1; i <= 24; i++) pos[i] -= theirs[25 - i];
  return pos;
}

/** Writes a position `seat` sees back into both sides. */
export function store(pos: number[], seat: number, sides: number[][]): number[][] {
  const mine = Array<number>(26).fill(0);
  const theirs = Array<number>(26).fill(0);
  theirs[OFF] = sides[1 - seat][OFF];
  let seen = theirs[OFF];
  for (let i = 0; i <= BAR; i++) {
    if (pos[i] > 0) mine[i] = pos[i];
    else if (pos[i] < 0) {
      theirs[25 - i] = -pos[i];
      seen -= pos[i];
    }
  }
  theirs[BAR] = CHECKERS - seen;
  return seat === 0 ? [mine, theirs] : [theirs, mine];
}

/** Pips a side still has to travel. */
export function pips(side: number[]): number {
  let n = 0;
  for (let i = 1; i <= BAR; i++) n += i * side[i];
  return n;
}

/** The highest point holding one of the mover's checkers, or 0. */
function rearmost(pos: number[]): number {
  for (let i = BAR; i > 0; i--) if (pos[i] > 0) return i;
  return 0;
}

/** Where one die takes a checker from `from`, or -1 when it can't move. */
export function target(pos: number[], from: number, die: number, rear = rearmost(pos)): number {
  if (pos[from] <= 0) return -1;
  if (rear === BAR && from !== BAR) return -1;
  const to = from - die;
  if (to > 0) return pos[to] >= -1 ? to : -1;
  if (rear > 6) return -1;
  return to === 0 || from === rear ? OFF : -1;
}

/** Plays a step in place. Returns true on a hit. */
export function apply(pos: number[], from: number, to: number): boolean {
  pos[from]--;
  const hit = to > 0 && pos[to] === -1;
  if (hit) pos[to] = 0;
  pos[to]++;
  return hit;
}

function undo(pos: number[], from: number, to: number, hit: boolean) {
  pos[from]++;
  pos[to] = hit ? -1 : pos[to] - 1;
}

/** Every step a single die allows, ignoring what must follow. */
function single(pos: number[], dice: number[]): Hop[] {
  const out: Hop[] = [];
  const rear = rearmost(pos);
  const low = rear === BAR ? BAR : 1;
  for (let from = rear; from >= low; from--) {
    if (pos[from] <= 0) continue;
    for (let d = 0; d < dice.length; d++) {
      if (d > 0 && dice[d] === dice[0]) break;
      const to = target(pos, from, dice[d], rear);
      if (to >= 0) out.push([from, to, dice[d]]);
    }
  }
  return out;
}

/** Whether any single die can be played. */
export function canMove(pos: number[], dice: number[]): boolean {
  const rear = rearmost(pos);
  const low = rear === BAR ? BAR : 1;
  for (let from = rear; from >= low; from--)
    for (const die of dice) if (target(pos, from, die, rear) >= 0) return true;
  return false;
}

/** The most dice that can still be played. */
function most(pos: number[], dice: number[]): number {
  if (!dice.length) return 0;
  let best = 0;
  const rear = rearmost(pos);
  const low = rear === BAR ? BAR : 1;
  const pair = dice.length > 1 && dice[0] !== dice[1];
  for (let from = rear; from >= low; from--) {
    if (pos[from] <= 0) continue;
    for (let d = 0; d < (pair ? 2 : 1); d++) {
      const to = target(pos, from, dice[d], rear);
      if (to < 0) continue;
      if (dice.length === 1) return 1;
      const hit = apply(pos, from, to);
      const n = 1 + most(pos, pair ? [dice[1 - d]] : dice.slice(1));
      undo(pos, from, to, hit);
      if (n > best) {
        best = n;
        if (best === dice.length) return best;
      }
    }
  }
  return best;
}

/**
 * The steps allowed next. As many dice as possible must be played, and when
 * only one of two different dice can be, it must be the higher.
 */
export function legal(pos: number[], dice: number[]): Hop[] {
  const all = single(pos, dice);
  if (dice.length < 2 || !all.length) return all;
  const work = pos.slice();
  let best = 0;
  const depth = all.map(([from, to, die]) => {
    const hit = apply(work, from, to);
    const n = 1 + most(work, without(dice, die));
    undo(work, from, to, hit);
    if (n > best) best = n;
    return n;
  });
  const kept = all.filter((_, i) => depth[i] === best);
  if (best === 1 && dice[0] !== dice[1]) {
    const high = Math.max(dice[0], dice[1]);
    if (kept.some((s) => s[2] === high)) return kept.filter((s) => s[2] === high);
  }
  return kept;
}

export interface Turn {
  steps: Hop[];
  pos: number[];
}

/**
 * Every distinct position a throw can reach, each with one way there. Stops
 * early after `limit` positions, which only very open doubles reach.
 */
export function turnsFor(start: number[], dice: number[], limit = 400): Turn[] {
  const pos = start.slice();
  const out: Turn[] = [];
  const seen = new Set<string>();
  const path: Hop[] = [];
  let deepest = 0;
  let high = 0;
  const pair = dice.length === 2 && dice[0] !== dice[1];
  const key = () => {
    let k = '';
    for (let i = 0; i <= BAR; i++) k += String.fromCharCode(pos[i] + 80);
    return k;
  };

  const record = () => {
    const n = path.length;
    if (n === 0) return;
    const die = path[0][2];
    if (n > deepest || (pair && n === 1 && deepest === 1 && die > high)) {
      out.length = 0;
      deepest = n;
      high = die;
    } else if (n < deepest || (pair && n === 1 && die < high)) return;
    const k = `=${n}${pair ? high : 0}${key()}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ steps: path.slice(), pos: pos.slice() });
  };

  const walk = (rest: number[]) => {
    if (out.length >= limit && deepest === dice.length) return;
    const rear = rearmost(pos);
    let moved = false;
    if (rest.length) {
      const low = rear === BAR ? BAR : 1;
      const both = rest.length === 2 && rest[0] !== rest[1];
      for (let from = rear; from >= low; from--) {
        if (pos[from] <= 0) continue;
        for (let d = 0; d < (both ? 2 : 1); d++) {
          const die = rest[d];
          const to = target(pos, from, die, rear);
          if (to < 0) continue;
          moved = true;
          const hit = apply(pos, from, to);
          path.push([from, to, die]);
          const next = both ? [rest[1 - d]] : rest.slice(1);
          if (next.length) {
            const k = `${next[0]}${next.length}${key()}`;
            if (!seen.has(k)) {
              seen.add(k);
              walk(next);
            }
          } else record();
          path.pop();
          undo(pos, from, to, hit);
        }
      }
    }
    if (!moved) record();
  };
  walk(dice);
  return out;
}

/** Points a finished game is worth before the cube: 1, 2 for a gammon, 3 for a backgammon. */
export function worth(loser: number[]): number {
  if (loser[OFF] > 0) return 1;
  for (let i = 19; i <= BAR; i++) if (loser[i] > 0) return 3;
  return 2;
}

export interface Route {
  from: number;
  to: number;
  hops: Hop[];
}

/**
 * Everywhere one checker can go this turn, using one die or several in a row.
 * Shorter routes come first, so a single die wins over a combination.
 */
export function routes(start: number[], dice: number[]): Route[] {
  const pos = start.slice();
  const out: Route[] = [];
  const seen = new Set<number>();
  let layer: { from: number; at: number; hops: Hop[]; rest: number[] }[] = [];
  const add = (from: number, hop: Hop, hops: Hop[], rest: number[]) => {
    const key = from * 32 + hop[1];
    const next = { from, at: hop[1], hops: hops.concat([hop]), rest: without(rest, hop[2]) };
    layer.push(next);
    if (!seen.has(key)) {
      seen.add(key);
      out.push({ from, to: hop[1], hops: next.hops });
    }
  };
  // The lower die first, so bearing off keeps the higher one.
  const first = legal(pos, dice).sort((a, b) => a[2] - b[2]);
  for (const hop of first) add(hop[0], hop, [], dice);
  while (layer.length) {
    const prev = layer;
    layer = [];
    const tried = new Set<string>();
    for (const r of prev) {
      if (!r.rest.length || r.at === OFF) continue;
      const k = `${r.from}:${r.at}:${r.rest.join()}`;
      if (tried.has(k)) continue;
      tried.add(k);
      const hits = r.hops.map(([f, t]) => apply(pos, f, t));
      for (const hop of legal(pos, r.rest)) if (hop[0] === r.at) add(r.from, hop, r.hops, r.rest);
      for (let i = r.hops.length - 1; i >= 0; i--) undo(pos, r.hops[i][0], r.hops[i][1], hits[i]);
    }
  }
  return out;
}
