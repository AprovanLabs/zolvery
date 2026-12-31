// The rules of Six Tricks. Hand 0 is yours, hand 2 your partner's, and the
// computer defends with hands 1 and 3. Play passes clockwise from 0 to 3.
import {
  dayNumber,
  followSuit,
  isCard,
  type Play,
  type PlayingCard,
  type PuzzleBank,
  type Result,
  refuse,
  type Strength,
  type Suit,
  suitName,
  suitOf,
  trickWinner,
} from 'zolvery';
import { choose, maskOf, Solver, TooLong } from './solver';

export const TRIES = 3;
/** Most positions searched in one move, well inside the rules budget. */
export const NODES = 40_000;

const ORDER: Suit[] = ['S', 'H', 'C', 'D'];
const RANKS = '9TJQKA';
const CARDS: PlayingCard[] = ORDER.flatMap((s) => [...RANKS].map((r) => `${r}${s}` as PlayingCard));

export const cardOf = (c: number) => CARDS[c];
export const indexOf = (c: PlayingCard) => CARDS.indexOf(c);
export const suitAt = (i: number): Suit | null => ORDER[i] ?? null;
export const trumpIndex = (t: Suit | null) => (t ? ORDER.indexOf(t) : -1);
export const mine = (hand: number) => hand % 2 === 0;

/** Monday to Sunday: gentler deals open the week. */
const WEEK: Strength[] = ['easy', 'easy', 'medium', 'medium', 'medium', 'hard', 'hard'];

/** The deal for a day. Each level runs through its deals before any repeats. */
export function forDay(bank: PuzzleBank, day: string): string {
  const n = dayNumber(day) + 3; // 1970-01-01 was a Thursday.
  const week = Math.floor(n / 7);
  const at = n - week * 7;
  const level = WEEK[at];
  const days = WEEK.filter((l) => l === level).length;
  const i = week * days + WEEK.slice(0, at).filter((l) => l === level).length;
  const count = bank.count(level);
  return bank.get(level, ((i % count) + count) % count);
}

/** Days before any deal comes round again. */
export const distinctDays = (bank: PuzzleBank) =>
  Math.min(
    ...WEEK.map((l) => Math.floor((bank.count(l) * 7) / WEEK.filter((x) => x === l).length)),
  );

export interface Deal {
  target: number;
  trump: Suit | null;
  hands: PlayingCard[][];
  /** The hand that leads first. */
  leader: number;
  /** The card the defense opens with, when it leads. */
  opening: PlayingCard | null;
}

// Text form: `4H 1:KD AKQ.T.9J.- ...` is the target, the trump suit or N for
// none, the leading hand and its opening card, then four hands from yours
// clockwise, each listing spades, hearts, clubs, and diamonds.

export function write(d: Deal): string {
  const hand = (h: PlayingCard[]) =>
    ORDER.map((s) => {
      const r = h.filter((c) => suitOf(c) === s).map((c) => c[0]);
      return r.sort((a, b) => RANKS.indexOf(b) - RANKS.indexOf(a)).join('') || '-';
    }).join('.');
  const lead = d.opening ? `${d.leader}:${d.opening}` : `${d.leader}`;
  return [`${d.target}${d.trump ?? 'N'}`, lead, ...d.hands.map(hand)].join(' ');
}

export function read(text: unknown): Deal {
  const bad = (why: string): never => {
    throw new Error(`A deal needs ${why}`);
  };
  const shape = 'the form "4H 1:KD AK.Q.T9.J ..."';
  if (typeof text !== 'string' || text.length > 120) return bad(shape);
  const parts = text.trim().toUpperCase().split(/\s+/);
  const goal = /^([1-6])([SHCDN])$/.exec(parts[0]);
  const lead = /^([0-3])(?::([9TJQKA][SHCD]))?$/.exec(parts[1] ?? '');
  if (parts.length !== 6 || !goal || !lead) return bad(shape);
  const hands = parts.slice(2).map((p) => {
    const suits = p.split('.');
    if (suits.length !== 4 || !suits.every((s) => /^(-|[9TJQKA]{1,6})$/.test(s))) bad(shape);
    return suits.flatMap((s, i) =>
      s === '-' ? [] : [...s].map((r) => `${r}${ORDER[i]}` as PlayingCard),
    );
  });
  const size = hands[0].length;
  if ((size !== 5 && size !== 6) || hands.some((h) => h.length !== size))
    bad('five or six cards in every hand');
  const all = hands.flat();
  if (new Set(all).size !== all.length) bad('each card only once');
  if (size === 5 && all.some((c) => c[0] === '9')) bad('tens to aces in five-card hands');
  const target = Number(goal[1]);
  if (target > size) bad(`a target of at most ${size}`);
  const leader = Number(lead[1]);
  const opening = (lead[2] as PlayingCard | undefined) ?? null;
  if (opening && (mine(leader) || !hands[leader].includes(opening)))
    bad('an opening card from the defending hand that leads');
  return { target, trump: goal[2] === 'N' ? null : (goal[2] as Suit), hands, leader, opening };
}

export interface Finished {
  plays: Play[];
  winner: number;
}

export interface Table {
  hands: PlayingCard[][];
  trick: Play[];
  done: Finished[];
  /** The hand to play next. */
  turn: number;
  taken: number;
}

/** Replays the cards played so far. */
export function tableOf(d: Deal, played: readonly PlayingCard[]): Table {
  const t: Table = {
    hands: d.hands.map((h) => h.slice()),
    trick: [],
    done: [],
    turn: d.leader,
    taken: 0,
  };
  for (const card of played) put(t, card, d.trump);
  return t;
}

function put(t: Table, card: PlayingCard, trump: Suit | null) {
  const h = t.hands[t.turn];
  h.splice(h.indexOf(card), 1);
  t.trick.push({ seat: t.turn, card });
  t.turn = (t.turn + 1) % 4;
  if (t.trick.length < 4) return;
  const winner = trickWinner(t.trick, { trump })!.seat;
  t.done.push({ plays: t.trick, winner });
  t.trick = [];
  t.turn = winner;
  if (mine(winner)) t.taken++;
}

export const sizeOf = (d: Deal) => d.hands[0].length;
export const made = (d: Deal, t: Table) => t.taken >= d.target;
export const beaten = (d: Deal, t: Table) => t.done.length - t.taken > sizeOf(d) - d.target;
export const legal = (t: Table) => followSuit(t.hands[t.turn], t.trick);

const masks = (t: Table) => t.hands.map((h) => maskOf(h.map(indexOf)));
const leaderOf = (t: Table) => (t.trick.length ? t.trick[0].seat : t.turn);

/** The best card for the hand to play, and whether it keeps that side's aim. */
export function best(d: Deal, t: Table, solver = new Solver(trumpIndex(d.trump), NODES)) {
  const open = legal(t);
  if (open.length === 1) return { card: open[0], found: true };
  const trump = trumpIndex(d.trump);
  try {
    const r = choose(
      solver,
      masks(t),
      leaderOf(t),
      t.trick.map((p) => indexOf(p.card)),
      trump,
      d.target - t.taken,
    );
    return { card: cardOf(r.card), found: r.found };
  } catch (e) {
    if (e instanceof TooLong) return { card: open[0], found: true };
    throw e;
  }
}

/** Whether the target can still be made. */
export function reachable(d: Deal, t: Table, solver = new Solver(trumpIndex(d.trump), NODES)) {
  return solver.makes(
    masks(t),
    leaderOf(t),
    t.trick.map((p) => indexOf(p.card)),
    d.target - t.taken,
  );
}

/** Checks that a deal can be made and that defending it fits the budget. */
export function checked(d: Deal): Deal {
  const solver = new Solver(trumpIndex(d.trump), NODES);
  try {
    if (!reachable(d, tableOf(d, d.opening ? [d.opening] : []), solver))
      throw new Error(`This deal can't make ${d.target} tricks`);
  } catch (e) {
    if (e instanceof TooLong) throw new Error('This deal takes too long to defend');
    throw e;
  }
  return d;
}

/** Plays for the defense until one of your hands is due. */
function answer(d: Deal, played: PlayingCard[], t: Table) {
  const solver = new Solver(trumpIndex(d.trump), NODES);
  while (!mine(t.turn) && !made(d, t) && !beaten(d, t)) {
    const card = !played.length && d.opening ? d.opening : best(d, t, solver).card;
    played.push(card);
    put(t, card, d.trump);
  }
}

/** One way to make the target from the start. */
export function solution(d: Deal): PlayingCard[] {
  const played: PlayingCard[] = [];
  const t = tableOf(d, []);
  answer(d, played, t);
  const solver = new Solver(trumpIndex(d.trump), NODES);
  while (!made(d, t) && !beaten(d, t)) {
    const { card } = best(d, t, solver);
    played.push(card);
    put(t, card, d.trump);
    answer(d, played, t);
  }
  return played;
}

export interface State {
  deal: Deal;
  played: PlayingCard[];
  /** The try under way, from 1. */
  tries: number;
  level: Strength | null;
  /** A card a hint points to in practice. */
  hint: PlayingCard | null;
  /** Whether a hint found this try lost. */
  lost: boolean;
  /** One winning line, shown once every try is spent. */
  line: PlayingCard[] | null;
}

export function start(deal: Deal, level: Strength | null): State {
  const s: State = { deal, played: [], tries: 1, level, hint: null, lost: false, line: null };
  answer(deal, s.played, tableOf(deal, []));
  return s;
}

export function play(s: State, card: unknown) {
  const t = tableOf(s.deal, s.played);
  if (beaten(s.deal, t)) refuse('This try is over');
  if (!isCard(card) || !t.hands[t.turn].includes(card))
    refuse(t.turn === 0 ? 'Play a card from your hand' : "Play a card from your partner's hand");
  if (!legal(t).includes(card)) refuse(`Follow suit with ${suitName(suitOf(t.trick[0].card))}`);
  s.played.push(card);
  put(t, card, s.deal.trump);
  s.hint = null;
  s.lost = false;
  answer(s.deal, s.played, t);
  if (beaten(s.deal, t) && s.tries >= TRIES) s.line = solution(s.deal);
}

export const begun = (s: State) => s.played.length > (mine(s.deal.leader) ? 0 : 1);

/** Gives up this try, or moves on from a beaten one. */
export function retry(s: State) {
  if (s.tries >= TRIES) refuse('This is your last try');
  if (!begun(s)) refuse('Play a card first');
  s.tries++;
  s.played = [];
  s.hint = null;
  s.lost = false;
  answer(s.deal, s.played, tableOf(s.deal, []));
}

export function hint(s: State) {
  if (!s.level) refuse('Hints are for practice');
  const t = tableOf(s.deal, s.played);
  if (beaten(s.deal, t)) refuse('This try is over');
  const solver = new Solver(trumpIndex(s.deal.trump), NODES);
  const r = best(s.deal, t, solver);
  let found = r.found;
  if (legal(t).length === 1) {
    try {
      found = reachable(s.deal, t, solver);
    } catch (e) {
      if (!(e instanceof TooLong)) throw e;
    }
  }
  s.hint = found ? r.card : null;
  s.lost = !found;
}

export function outcome(s: State): Result | null {
  const t = tableOf(s.deal, s.played);
  if (made(s.deal, t))
    return {
      winners: [0],
      label: s.tries === 1 ? 'Made on the first try' : `Made in ${s.tries} tries`,
    };
  return beaten(s.deal, t) && s.tries >= TRIES ? { winners: [], label: 'Out of tries' } : null;
}
