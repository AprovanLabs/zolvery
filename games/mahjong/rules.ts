import {
  deal,
  isMahjongTile,
  MAHJONG,
  mahjongRank,
  mahjongSet,
  mahjongSuit,
  type Random,
  type Result,
  refuse,
  type Seat,
  type MahjongTile as T,
  without,
} from 'zolvery';

export const SEATS = [0, 1, 2, 3];
export const SETS = 4;
export const LENGTHS: Record<string, number> = { one: 1, four: 4 };
export const WINDS = ['East', 'South', 'West', 'North'];

export const after = (seat: Seat, by = 1) => (seat + by) % 4;
/** 0 east, 1 south, 2 west, 3 north. The dealer is east. */
export const windOf = (seat: Seat, hand: number) => (seat - (hand % 4) + 4) % 4;
export const dealerOf = (hand: number) => hand % 4;

export interface Meld {
  tiles: T[];
  /** The seat whose discard was taken, or null for four drawn by oneself. */
  from: Seat | null;
}

/** One discard, and who took it. */
export interface Discard {
  seat: Seat;
  tile: T;
  by?: Seat;
}

/** What a seat may do with a discard. A tile names the lowest tile of a run. */
export type Take = 'win' | 'three' | 'four' | T;

export interface Line {
  label: string;
  points: number;
}

export interface Won {
  seat: Seat;
  /** Who discarded the winning tile, or null when the winner drew it. */
  from: Seat | null;
  tile: T;
  /** The winner's hand, arranged. */
  groups: T[][];
  lines: Line[];
  points: number;
}

export type Phase = 'play' | 'claim' | 'over';

interface Table {
  length: number;
  hand: number;
  phase: Phase;
  /** Whose turn it is, or who discarded the tile on offer. */
  turn: Seat;
  melds: Meld[][];
  discards: Discard[];
  scores: number[];
  /** Points each seat won in each finished hand. */
  history: number[][];
  won: Won | null;
  ready: boolean[];
}

export interface State extends Table {
  wall: T[];
  hands: T[][];
  drawn: T | null;
  /** What each seat may take of the latest discard. */
  offers: Take[][];
  answers: (Take | 'pass' | null)[];
}

export interface View extends Table {
  tiles: T[];
  left: number;
  drawn: T | null;
  offers: Take[];
  answer: Take | 'pass' | null;
}

export const held = (hand: readonly T[], t: T) => {
  let n = 0;
  for (const x of hand) if (x === t) n++;
  return n;
};

export const suited = (t: T) => t[1] !== 'w' && t[1] !== 'r';
export const shift = (t: T, by: number) => `${mahjongRank(t) + by}${t[1]}` as T;
export const need = (melds: readonly Meld[]) => SETS - melds.length;
export const isRun = (tiles: readonly T[]) => tiles[0] !== tiles[1];

export const canWin = (hand: readonly T[], melds: readonly Meld[]) =>
  MAHJONG.complete(hand, need(melds));

/** The tiles a claim lays down. */
export function claimed(t: T, take: Take): T[] {
  if (take === 'three') return [t, t, t];
  if (take === 'four') return [t, t, t, t];
  if (take === 'win') return [t];
  return [take, shift(take, 1), shift(take, 2)];
}

/** What `seat` may do with `t` discarded by `from`. */
export function offersFor(
  hand: readonly T[],
  melds: readonly Meld[],
  t: T,
  from: Seat,
  seat: Seat,
  left: number,
): Take[] {
  if (seat === from) return [];
  const out: Take[] = [];
  if (canWin([...hand, t], melds)) out.push('win');
  if (left === 0) return out;
  const n = held(hand, t);
  if (n >= 2) out.push('three');
  if (n === 3) out.push('four');
  if (seat === after(from) && suited(t)) {
    const r = mahjongRank(t);
    for (let low = Math.max(1, r - 2); low <= Math.min(7, r); low++) {
      const start = shift(t, low - r);
      if (claimed(t, start).every((x) => x === t || hand.includes(x))) out.push(start);
    }
  }
  return out;
}

/** Kinds that may become four of a kind on one's own turn. */
export function kongsFor(hand: readonly T[], melds: readonly Meld[], left: number): T[] {
  if (left === 0) return [];
  const out: T[] = [];
  for (let i = 0; i < hand.length; i++) {
    const t = hand[i];
    if (hand[i - 1] === t) continue;
    if (
      held(hand, t) === 4 ||
      melds.some((m) => m.tiles.length === 3 && !isRun(m.tiles) && m.tiles[0] === t)
    )
      out.push(t);
  }
  return out;
}

// Scoring

export function score(hand: readonly T[], melds: readonly Meld[], wind: number, self: boolean) {
  let best: { groups: T[][]; lines: Line[]; points: number } | null = null;
  for (const split of MAHJONG.splits(hand, need(melds))) {
    const sets = [...melds.map((m) => m.tiles), ...split.sets];
    const lines: Line[] = [{ label: 'Winning hand', points: 2 }];
    const add = (label: string, points: number) => lines.push({ label, points });
    if (self) add('Self-drawn win', 1);
    if (melds.every((m) => m.from === null)) add('No claimed sets', 1);
    const same = sets.filter((s) => !isRun(s));
    const dragons = same.filter((s) => s[0][1] === 'r').length;
    if (dragons) add(dragons === 1 ? 'Dragon set' : `${dragons} dragon sets`, dragons);
    if (same.some((s) => s[0] === `${wind + 1}w`)) add(`${WINDS[wind]} wind set`, 1);
    const fours = sets.filter((s) => s.length === 4).length;
    if (fours) add(fours === 1 ? 'Four of a kind' : `${fours} fours of a kind`, fours);
    if (same.length === SETS) add('All matching sets', 3);
    const all = [split.pair, ...sets.map((s) => s[0])];
    const suits = new Set(all.filter(suited).map(mahjongSuit)).size;
    if (suits === 0) add('Only winds and dragons', 6);
    else if (suits === 1) {
      if (all.every(suited)) add('All one suit', 6);
      else add('One suit plus honors', 3);
    }
    const points = lines.reduce((n, l) => n + l.points, 0);
    if (!best || points > best.points)
      best = { groups: [...sets, [split.pair, split.pair]], lines, points };
  }
  return best;
}

// Play

const zeros = () => SEATS.map(() => 0);
const none = <X>() => SEATS.map((): X[] => []);

function drawFor(s: State, seat: Seat) {
  if (!s.wall.length) return finish(s, null);
  const t = s.wall.pop()!;
  s.hands[seat] = MAHJONG.sort([...s.hands[seat], t]);
  s.drawn = t;
  s.turn = seat;
  s.phase = 'play';
}

function fresh(s: State, random: Random) {
  const { hands, rest } = deal(mahjongSet(random), 4, 13);
  s.hands = hands.map((h) => MAHJONG.sort(h));
  s.wall = rest;
  s.melds = none();
  s.discards = [];
  s.offers = none();
  s.answers = SEATS.map(() => null);
  s.ready = SEATS.map(() => false);
  s.won = null;
  drawFor(s, dealerOf(s.hand));
}

export function start(length: number, random: Random): State {
  const s: State = {
    length,
    hand: 0,
    phase: 'play',
    turn: 0,
    melds: [],
    discards: [],
    scores: zeros(),
    history: [],
    won: null,
    ready: [],
    wall: [],
    hands: [],
    drawn: null,
    offers: [],
    answers: [],
  };
  fresh(s, random);
  return s;
}

function finish(s: State, won: Won | null) {
  const points = SEATS.map((i) => (won && won.seat === i ? won.points : 0));
  s.scores = s.scores.map((v, i) => v + points[i]);
  s.history.push(points);
  s.won = won;
  s.phase = 'over';
  s.drawn = null;
  s.offers = none();
  s.answers = SEATS.map(() => null);
}

function winWith(s: State, seat: Seat, tile: T, from: Seat | null) {
  const hand = from === null ? s.hands[seat] : [...s.hands[seat], tile];
  const got = score(hand, s.melds[seat], windOf(seat, s.hand), from === null)!;
  finish(s, { seat, from, tile, ...got });
}

const pending = (s: State) => SEATS.filter((i) => s.offers[i].length && s.answers[i] === null);

export function acting(s: State): Seat[] {
  if (s.phase === 'claim') return pending(s);
  if (s.phase === 'over') return SEATS.filter((i) => !s.ready[i]);
  return [s.turn];
}

function own(s: State, seat: Seat) {
  if (s.phase !== 'play') refuse("It isn't time for that");
  if (s.turn !== seat) refuse("It's not your turn");
}

export function discard(s: State, seat: Seat, t: unknown) {
  own(s, seat);
  if (!isMahjongTile(t) || !s.hands[seat].includes(t)) refuse("That tile isn't in your hand");
  s.hands[seat] = without(s.hands[seat], t);
  s.discards.push({ seat, tile: t });
  s.drawn = null;
  s.offers = SEATS.map((i) => offersFor(s.hands[i], s.melds[i], t, seat, i, s.wall.length));
  s.answers = SEATS.map(() => null);
  if (pending(s).length) s.phase = 'claim';
  else drawFor(s, after(seat));
}

export function win(s: State, seat: Seat) {
  own(s, seat);
  if (!s.drawn) refuse('Discard a tile first');
  if (!canWin(s.hands[seat], s.melds[seat])) refuse('You need four sets and a pair');
  winWith(s, seat, s.drawn, null);
}

export function kong(s: State, seat: Seat, t: unknown) {
  own(s, seat);
  if (!isMahjongTile(t) || !kongsFor(s.hands[seat], s.melds[seat], s.wall.length).includes(t))
    refuse("You can't make four of a kind with that");
  const open = s.melds[seat].find(
    (m) => m.tiles.length === 3 && !isRun(m.tiles) && m.tiles[0] === t,
  );
  if (open) {
    open.tiles.push(t);
    s.hands[seat] = without(s.hands[seat], t);
  } else {
    s.melds[seat].push({ tiles: [t, t, t, t], from: null });
    s.hands[seat] = s.hands[seat].filter((x) => x !== t);
  }
  drawFor(s, seat);
}

/** Lower wins: a win before matching tiles before a run, then the nearest seat. */
const rank = (take: Take, from: Seat, seat: Seat) =>
  (take === 'win' ? 0 : take === 'three' || take === 'four' ? 10 : 20) + after(seat, 4 - from);

export interface Claim {
  /** How many tiles had been discarded, so a late answer can't land on another tile. */
  at: number;
  take: Take | 'pass';
}

export function claim(s: State, seat: Seat, args: unknown) {
  const { at, take } = (args && typeof args === 'object' ? args : {}) as Partial<Claim>;
  if (s.phase !== 'claim' || at !== s.discards.length) refuse('That tile is gone');
  if (!s.offers[seat].length || s.answers[seat] !== null) refuse("You can't take that tile");
  if (take !== 'pass' && !s.offers[seat].includes(take as Take))
    refuse("You can't take that tile that way");
  s.answers[seat] = take!;

  const from = s.turn;
  let top: Seat | null = null;
  let best = Infinity;
  for (const i of SEATS) {
    const a = s.answers[i];
    if (a && a !== 'pass' && rank(a, from, i) < best) {
      best = rank(a, from, i);
      top = i;
    }
  }
  // Wait only for seats that could still outrank the best claim.
  if (pending(s).some((i) => s.offers[i].some((o) => rank(o, from, i) < best))) return;
  s.offers = none();
  const took = top === null ? null : (s.answers[top] as Take);
  s.answers = SEATS.map(() => null);
  if (top === null || took === null) return drawFor(s, after(from));

  const d = s.discards[s.discards.length - 1];
  d.by = top;
  if (took === 'win') return winWith(s, top, d.tile, from);
  const tiles = claimed(d.tile, took);
  let hand = s.hands[top];
  for (const x of without(tiles, d.tile)) hand = without(hand, x);
  s.hands[top] = hand;
  s.melds[top].push({ tiles, from });
  if (took === 'four') return drawFor(s, top);
  s.turn = top;
  s.phase = 'play';
  s.drawn = null;
}

export function next(s: State, seat: Seat, random: Random) {
  if (s.phase !== 'over') refuse('Finish this hand first');
  if (s.ready[seat]) refuse("You're already ready");
  s.ready[seat] = true;
  if (!s.ready.every(Boolean)) return;
  s.hand++;
  fresh(s, random);
}

export function outcome(s: State): Result | null {
  if (s.phase !== 'over' || s.history.length < s.length) return null;
  const high = Math.max(...s.scores);
  if (s.length === 1)
    return s.won
      ? { winners: [s.won.seat], label: `Mahjong for ${s.won.points} points` }
      : { winners: [], label: 'The wall ran out' };
  const winners = SEATS.filter((i) => s.scores[i] === high);
  return winners.length === 4
    ? { winners: [], label: 'Nobody scored' }
    : { winners, label: `${high} points` };
}

export function see(
  { wall, hands, drawn, offers, answers, ...table }: State,
  seat: Seat | null,
): View {
  return {
    ...table,
    tiles: seat === null ? [] : hands[seat],
    left: wall.length,
    drawn: seat === table.turn ? drawn : null,
    offers: seat === null ? [] : offers[seat],
    answer: seat === null ? null : answers[seat],
  };
}

/** How many of each kind this seat has seen. */
export function seenBy(v: View): Map<T, number> {
  const seen = new Map<T, number>();
  const add = (t: T) => seen.set(t, (seen.get(t) ?? 0) + 1);
  v.tiles.forEach(add);
  for (const d of v.discards) if (d.by === undefined) add(d.tile);
  for (const list of v.melds) for (const m of list) m.tiles.forEach(add);
  return seen;
}
