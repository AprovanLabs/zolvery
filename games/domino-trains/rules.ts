import {
  type Domino,
  deal,
  dominoHalves,
  dominoPips,
  dominoSet,
  hasPips,
  isDomino,
  isDouble,
  leaders,
  type Random,
  type Result,
  refuse,
  type Seat,
  sortDominoes,
  without,
} from 'zolvery';

export const MOST = 9;
export const LENGTHS: Record<string, number> = { '1': 1, '3': 3 };
/** Dominoes dealt to each player, by the number of players. */
export const DEALT: Record<number, number> = { 2: 10, 3: 10, 4: 9, 5: 8, 6: 8 };
/** The most dominoes kept to draw, so a small table's round doesn't drag. */
export const YARD = 12;

export const weight = (hand: readonly Domino[]) => hand.reduce((n, d) => n + dominoPips(d), 0);
export const hubTile = (hub: number) => `${hub}${hub}` as Domino;

export interface Train {
  /** Each written with the half toward the hub first. */
  tiles: Domino[];
  /** Whether anyone may build on a player's train. */
  open: boolean;
}

export interface Play {
  tile: Domino;
  /** A seat's train, or the shared one after them. */
  train: number;
}

export interface Event {
  seat: Seat;
  kind: 'lay' | 'draw' | 'pass';
  tile?: Domino;
  train?: number;
  /** What the move did to the mover's own train. */
  gate?: 'opened' | 'closed';
  /** The mover goes again. */
  again?: boolean;
}

export interface Outcome {
  /** Who went out, or null when nobody could move. */
  out: Seat | null;
  hands: Domino[][];
  added: number[];
}

export interface Table {
  rounds: number;
  round: number;
  first: Seat;
  hub: number;
  turn: Seat;
  /** One train per seat, then the shared train. */
  trains: Train[];
  scores: number[];
  events: Event[];
  /** Numbers each seat showed it lacked. */
  lacks: number[][];
  over: Outcome | null;
  ready: boolean[];
}

export interface State extends Table {
  hands: Domino[][];
  yard: Domino[];
  drawn: Domino | null;
}

export interface View extends Table {
  tiles: Domino[];
  drawn: Domino | null;
  left: number[];
  yard: number;
}

export const sharedOf = (t: Table) => t.trains.length - 1;

/** The number the next domino on a train must match. */
export function endOf(t: Pick<Table, 'hub' | 'trains'>, i: number) {
  const tiles = t.trains[i].tiles;
  return tiles.length ? dominoHalves(tiles[tiles.length - 1])[1] : t.hub;
}

export const mayUse = (t: Pick<Table, 'trains'>, seat: Seat, i: number) =>
  i === seat || i === t.trains.length - 1 || t.trains[i].open;

export function usable(t: Pick<Table, 'trains'>, seat: Seat) {
  const out: number[] = [];
  for (let i = 0; i < t.trains.length; i++) if (mayUse(t, seat, i)) out.push(i);
  return out;
}

export function plays(t: Pick<Table, 'hub' | 'trains'>, seat: Seat, hand: readonly Domino[]) {
  const out: Play[] = [];
  const ends = usable(t, seat).map((i) => [i, endOf(t, i)]);
  for (const tile of hand)
    for (const [train, n] of ends) if (hasPips(tile, n)) out.push({ tile, train });
  return out;
}

export const canPlay = (t: Pick<Table, 'hub' | 'trains'>, seat: Seat, hand: readonly Domino[]) =>
  usable(t, seat).some((i) => {
    const n = endOf(t, i);
    return hand.some((d) => hasPips(d, n));
  });

function fresh(s: State, random: Random) {
  const n = s.scores.length;
  s.hub = MOST - s.round;
  const d = deal(without(dominoSet(random, MOST), hubTile(s.hub)), n, DEALT[n] ?? 8);
  s.hands = d.hands.map(sortDominoes);
  s.yard = d.rest.slice(0, YARD);
  s.drawn = null;
  s.turn = (s.first + s.round) % n;
  s.trains = Array.from({ length: n + 1 }, (_, i) => ({ tiles: [], open: i === n }));
  s.events = [];
  s.lacks = s.hands.map(() => []);
  s.over = null;
  s.ready = s.hands.map(() => false);
}

export function start(n: number, rounds: number, random: Random): State {
  const s = {
    rounds,
    round: 0,
    first: random.int(0, n - 1),
    scores: Array<number>(n).fill(0),
  } as State;
  fresh(s, random);
  return s;
}

export const acting = (s: State): Seat[] =>
  s.over ? s.ready.flatMap((r, i) => (r ? [] : [i])) : [s.turn];

function check(s: State, seat: Seat) {
  if (s.over) refuse('This round is over');
  if (seat !== s.turn) refuse("It isn't your turn");
}

function pass(s: State) {
  s.turn = (s.turn + 1) % s.hands.length;
  s.drawn = null;
}

function close(s: State, out: Seat | null) {
  const added = s.hands.map(weight);
  added.forEach((p, i) => {
    s.scores[i] += p;
  });
  s.over = { out, hands: s.hands.map((h) => h.slice()), added };
  s.drawn = null;
}

/** With nothing left to draw, every train soon opens, so any fit anywhere keeps play going. */
function stuck(s: State) {
  if (s.yard.length) return false;
  const ends = new Set(s.trains.map((_, i) => endOf(s, i)));
  return !s.hands.some((h) =>
    h.some((d) => {
      const [a, b] = dominoHalves(d);
      return ends.has(a) || ends.has(b);
    }),
  );
}

export function lay(s: State, seat: Seat, args: unknown) {
  check(s, seat);
  const { tile, train } = (args ?? {}) as Play;
  if (!isDomino(tile) || !s.hands[seat].includes(tile)) refuse("That domino isn't in your hand");
  if (!Number.isInteger(train) || train < 0 || train >= s.trains.length) refuse('Pick a train');
  if (!mayUse(s, seat, train)) refuse('That train is closed to you');
  const end = endOf(s, train);
  if (!hasPips(tile, end)) refuse(`That train needs a ${end}`);
  const [a, b] = dominoHalves(tile);
  s.hands[seat] = without(s.hands[seat], tile);
  s.trains[train].tiles.push((a === end ? tile : `${b}${a}`) as Domino);
  const e: Event = { seat, kind: 'lay', tile, train };
  if (train === seat && s.trains[seat].open) {
    s.trains[seat].open = false;
    e.gate = 'closed';
  }
  s.events.push(e);
  s.drawn = null;
  if (!s.hands[seat].length) close(s, seat);
  else if (stuck(s)) close(s, null);
  else if (isDouble(tile)) e.again = true;
  else pass(s);
}

function strand(s: State, e: Event) {
  const own = s.trains[e.seat];
  if (!own.open) {
    own.open = true;
    e.gate = 'opened';
  }
  s.events.push(e);
  if (stuck(s)) close(s, null);
  else pass(s);
}

function lack(s: State, seat: Seat) {
  if (canPlay(s, seat, s.hands[seat])) refuse('You have a domino that fits');
  const ends = usable(s, seat).map((i) => endOf(s, i));
  s.lacks[seat] = [...new Set([...s.lacks[seat], ...ends])];
}

export function pull(s: State, seat: Seat) {
  check(s, seat);
  if (!s.yard.length) refuse('No dominoes left to draw');
  lack(s, seat);
  const d = s.yard.shift()!;
  s.hands[seat] = sortDominoes([...s.hands[seat], d]);
  if (!canPlay(s, seat, [d])) return strand(s, { seat, kind: 'draw' });
  s.drawn = d;
  s.events.push({ seat, kind: 'draw', again: true });
}

export function knock(s: State, seat: Seat) {
  check(s, seat);
  if (canPlay(s, seat, s.hands[seat])) refuse('You have a domino that fits');
  if (s.yard.length) refuse('Draw a domino first');
  lack(s, seat);
  strand(s, { seat, kind: 'pass' });
}

export function next(s: State, seat: Seat, random: Random) {
  if (!s.over) refuse('Finish this round first');
  if (s.ready[seat]) refuse("You're already ready");
  s.ready[seat] = true;
  if (!s.ready.every(Boolean)) return;
  s.round++;
  fresh(s, random);
}

export function outcome(s: State): Result | null {
  if (!s.over || s.round + 1 < s.rounds) return null;
  const w = leaders(s.scores.map((x) => -x));
  return { winners: w.length === 1 ? w : [] };
}

/** The trains as they stood after the first `upto` events. */
export function replay(events: readonly Event[], upto: number, hub: number, seats: number) {
  const trains: Train[] = Array.from({ length: seats + 1 }, (_, i) => ({
    tiles: [],
    open: i === seats,
  }));
  for (let k = 0; k < upto; k++) {
    const e = events[k];
    if (e.tile && e.train !== undefined) {
      const end = endOf({ hub, trains }, e.train);
      const [a, b] = dominoHalves(e.tile);
      trains[e.train].tiles.push((a === end ? e.tile : `${b}${a}`) as Domino);
    }
    if (e.gate) trains[e.seat].open = e.gate === 'opened';
  }
  return trains;
}

export function see({ hands, yard, drawn, ...t }: State, seat: Seat | null): View {
  return {
    ...t,
    tiles: seat === null ? [] : hands[seat],
    drawn: seat === t.turn ? drawn : null,
    left: hands.map((h) => h.length),
    yard: yard.length,
  };
}
