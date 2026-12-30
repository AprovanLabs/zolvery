// Choosing a move on the board, one tap at a time.
import {
  CENTER,
  gateOf,
  nextStretches,
  placeOf,
  replay,
  type Table,
  type Use,
  uses,
} from './board';

/** What the player has chosen so far this turn. */
export interface Draft {
  card: string | null;
  /** The marble chosen, or -1. */
  from: number;
  /** Stretches of a seven chosen so far. */
  path: number[];
  /** Index of the stretch of a seven lined up, or -1 for the longest. */
  aim: number;
}

export const NONE: Draft = { card: null, from: -1, path: [], aim: -1 };

export interface Option extends Use {
  i: number;
  /** Places on the board. */
  from: number;
  to: number;
  /** Steps of a seven. */
  n: number;
}

export interface Choice {
  /** The board as drawn, with any stretches of a seven taken. */
  t: Table;
  seven: boolean;
  /** Steps of a seven left. */
  left: number;
  /** Every option, and those on offer now. */
  all: Option[];
  shown: Option[];
  /** Marbles that can be chosen. */
  sources: number[];
  /** The marble chosen, by the player or because it is the only one. */
  from: number;
}

const unique = (xs: number[]) => xs.filter((x, k) => xs.indexOf(x) === k);

export function choice(t: Table, seat: number, rank: string, d: Draft): Choice {
  const opt = (on: Table, u: Use, n: number): Option => ({
    ...u,
    i: u.path[0],
    from: placeOf(on, seat, on.at[u.path[0]]),
    to: placeOf(on, seat, u.path[1]),
    n,
  });
  if (rank === '7') {
    const { t: now, left } = replay(t, d.path);
    const all = nextStretches(now, seat, left, d.path).map((s) =>
      opt(now, { path: [s.i, s.to] }, s.n),
    );
    const sources = unique(all.map((o) => o.i));
    const from = sources.includes(d.from) ? d.from : sources.length === 1 ? sources[0] : -1;
    return {
      t: now,
      seven: true,
      left,
      all,
      shown: all.filter((o) => o.i === from),
      sources,
      from,
    };
  }
  // Where a jack could both hit and swap with one rival, it hits.
  const all: Option[] = [];
  for (const u of uses(t, seat, rank)) {
    const o = opt(t, u, 0);
    if (o.swap === undefined || !all.some((x) => x.i === o.i && x.to === o.to)) all.push(o);
  }
  const sources = unique(all.map((o) => o.i));
  const from = sources.includes(d.from) ? d.from : sources.length === 1 ? sources[0] : -1;
  const clash = unique(all.map((o) => o.to)).length < all.length;
  const shown = from >= 0 ? all.filter((o) => o.i === from) : clash ? [] : all;
  return { t, seven: false, left: 0, all, shown, sources, from };
}

export type Tap = { kind: 'play'; use: Use } | { kind: 'draft'; draft: Draft } | { kind: 'none' };

const useOf = (o: Option): Use =>
  o.swap === undefined ? { path: o.path } : { path: o.path, swap: o.swap };

/** Takes one option. */
export function take(c: Choice, d: Draft, o: Option): Tap {
  if (!c.seven) return { kind: 'play', use: useOf(o) };
  const path = d.path.concat(o.path);
  if (o.n === c.left) return { kind: 'play', use: { path } };
  return { kind: 'draft', draft: { ...d, from: -1, path, aim: -1 } };
}

/** What tapping place `p` does. */
export function tap(c: Choice, d: Draft, p: number): Tap {
  const o = c.shown.find((x) => x.to === p);
  if (o) return take(c, d, o);
  const mine = c.all.filter((x) => x.from === p);
  if (!mine.length) return { kind: 'none' };
  if (!c.seven && mine.length === 1) return take(c, d, mine[0]);
  const i = mine[0].i;
  return { kind: 'draft', draft: { ...d, from: c.from === i && d.from === i ? -1 : i, aim: -1 } };
}

/** The stretch of a seven lined up: the one aimed at, else the longest. */
export function aimed(c: Choice, d: Draft): Option | undefined {
  if (!c.seven || !c.shown.length) return undefined;
  return c.shown[d.aim] ?? c.shown[c.shown.length - 1];
}

/** The stretches the stepper moves between. Out of the center, those by one corner. */
export function lane(c: Choice, aim: Option): Option[] {
  if (c.t.at[aim.i] !== CENTER) return c.shown;
  const gate = gateOf(aim.path[1], aim.n);
  return c.shown.filter((o) => gateOf(o.path[1], o.n) === gate);
}

/** The rival marble an option would send back or swap with, or -1. */
export function rival(c: Choice, o: Option): number {
  if (o.swap !== undefined) return o.swap;
  return o.to < c.t.occ.length ? c.t.occ[o.to] : -1;
}
