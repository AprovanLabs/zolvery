import { deck, draw, type PlayingCard, type Random, rankValue, refuse, type Seat } from 'zolvery';

export const START = 100;
export const HANDS = 10;

export type Outcome = 'win' | 'lose' | 'push' | 'bust';

export interface Player {
  /** Points not staked on the current hand. */
  points: number;
  /** Points staked on the current hand. Null until the seat has chosen. */
  stake: number | null;
  cards: PlayingCard[];
  outcome: Outcome | null;
}

export interface State {
  /** The hand being played, from 1. */
  hand: number;
  /** `stake` while seats choose. The cards of the hand before stay on the table until the deal. */
  phase: 'stake' | 'play' | 'over';
  players: Player[];
  dealer: PlayingCard[];
  deck: PlayingCard[];
  turn: Seat;
  /** What each seat staked on the hand shown, kept while the next stakes are chosen. */
  staked: number[];
}

export interface View {
  hand: number;
  phase: State['phase'];
  players: Player[];
  /** Null is the dealer's face-down card. */
  dealer: (PlayingCard | null)[];
  left: number;
  turn: Seat;
  staked: number[];
}

/** 1 for an ace, 10 for a face card, otherwise the rank. */
export function worth(card: PlayingCard): number {
  const r = rankValue(card);
  return r === 14 ? 1 : Math.min(r, 10);
}

/** A hand's best total, and whether an ace still counts as 11. */
export function count(cards: readonly (PlayingCard | null)[]): { total: number; soft: boolean } {
  let total = 0;
  let ace = false;
  for (const c of cards) {
    if (c === null) continue;
    const w = worth(c);
    total += w;
    if (w === 1) ace = true;
  }
  return ace && total <= 11 ? { total: total + 10, soft: true } : { total, soft: false };
}

export const total = (cards: readonly (PlayingCard | null)[]) => count(cards).total;

export function open(seats: number): State {
  return {
    hand: 1,
    phase: 'stake',
    players: Array.from({ length: seats }, () => ({
      points: START,
      stake: null,
      cards: [],
      outcome: null,
    })),
    dealer: [],
    deck: [],
    turn: 0,
    staked: Array<number>(seats).fill(0),
  };
}

export function turnOf(s: Pick<State, 'phase' | 'players' | 'turn'>): Seat[] {
  if (s.phase === 'play') return [s.turn];
  if (s.phase === 'over') return [];
  return s.players.flatMap((p, i) => (p.stake === null && p.points > 0 ? [i] : []));
}

export const canDouble = (p: Player, left: number) =>
  p.cards.length === 2 && left > 0 && p.points >= (p.stake ?? 0);

/** Sitting out is offered only while another seat could still play the hand. */
export const canSitOut = (s: Pick<State, 'players'>) =>
  s.players.filter((p) => p.points + (p.stake ?? 0) > 0).length > 1;

export function stake(s: State, seat: Seat, amount: unknown, random: Random) {
  if (s.phase !== 'stake') refuse('The cards are already dealt');
  const p = s.players[seat];
  if (typeof amount !== 'number' || !Number.isInteger(amount) || amount < 1)
    refuse('Stake a whole number of points, at least 1');
  if (amount > p.points) refuse(`You only have ${p.points} points`);
  p.points -= amount;
  p.stake = amount;
  if (!turnOf(s).length) dealHand(s, random);
}

export function sitOut(s: State, seat: Seat, random: Random) {
  if (s.phase !== 'stake') refuse('The cards are already dealt');
  if (!canSitOut(s)) refuse('Stake some points to play');
  s.players[seat].stake = 0;
  if (!turnOf(s).length) dealHand(s, random);
}

function dealHand(s: State, random: Random) {
  // Every hand shuffles once, even when nobody plays it, so the same seed deals the same hands.
  s.deck = deck('standard', random);
  s.dealer = [];
  s.staked = s.players.map((p) => p.stake ?? 0);
  for (const p of s.players) {
    p.cards = [];
    p.outcome = null;
  }
  if (!s.staked.some(Boolean)) {
    next(s);
    return;
  }
  for (let i = 0; i < 2; i++) {
    for (const p of s.players) if (p.stake) p.cards.push(take(s));
    s.dealer.push(take(s));
  }
  s.phase = 'play';
  advance(s, 0);
}

/** Gives the turn to the first seat from `from` that still has a choice. */
function advance(s: State, from: Seat) {
  for (let i = from; i < s.players.length; i++) {
    const p = s.players[i];
    if (p.cards.length && s.deck.length && total(p.cards) < 21) {
      s.turn = i;
      return;
    }
  }
  settle(s);
}

function acting(s: State, seat: Seat): Player {
  if (s.phase !== 'play') refuse('Stake points first');
  return s.players[seat];
}

function take(s: State): PlayingCard {
  const { drawn, rest } = draw(s.deck);
  s.deck = rest;
  return drawn[0];
}

function give(s: State, p: Player) {
  p.cards.push(take(s));
  if (total(p.cards) > 21) p.outcome = 'bust';
}

export function hit(s: State, seat: Seat) {
  give(s, acting(s, seat));
  advance(s, seat);
}

export function stand(s: State, seat: Seat) {
  acting(s, seat);
  advance(s, seat + 1);
}

export function double(s: State, seat: Seat) {
  const p = acting(s, seat);
  if (p.cards.length !== 2) refuse('You can double only on your first two cards');
  const more = p.stake!;
  if (p.points < more) refuse('Not enough points to double');
  p.points -= more;
  p.stake = more * 2;
  s.staked[seat] = p.stake;
  give(s, p);
  advance(s, seat + 1);
}

function settle(s: State) {
  const live = s.players.some((p) => p.cards.length && !p.outcome);
  while (live && s.deck.length && total(s.dealer) < 17) s.dealer.push(take(s));
  const house = total(s.dealer);
  for (const p of s.players) {
    if (!p.cards.length || p.outcome) continue;
    const mine = total(p.cards);
    if (house > 21 || mine > house) {
      p.outcome = 'win';
      p.points += p.stake! * 2;
    } else if (mine === house) {
      p.outcome = 'push';
      p.points += p.stake!;
    } else p.outcome = 'lose';
  }
  next(s);
}

function next(s: State) {
  s.deck = [];
  for (const p of s.players) p.stake = null;
  if (s.hand >= HANDS || s.players.every((p) => p.points === 0)) {
    s.phase = 'over';
    return;
  }
  s.hand++;
  s.phase = 'stake';
}

export function view(s: State): View {
  return {
    hand: s.hand,
    phase: s.phase,
    players: s.players,
    dealer: s.dealer.map((c, i) => (s.phase === 'play' && i === 1 ? null : c)),
    left: s.deck.length,
    turn: s.turn,
    staked: s.staked,
  };
}
