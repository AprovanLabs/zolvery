import {
  bestOf,
  endTurn,
  handOver,
  keepSets,
  type Random,
  type Reroll,
  type RoundTally,
  refuse,
  rerollOdds,
  rerollTurn,
  rollsLeft,
  type Seat,
  type Strength,
  startRounds,
} from 'zolvery';
import { BELOW, HANDS, KEEP_ONE, KEEP_TWO, ONCE, STAND, TWICE } from './odds';

export const ROLLS = 3;
const dice = rerollTurn({ dice: 3, rolls: ROLLS });

export interface Hand {
  seat: Seat;
  dice: number[];
  rolls: number;
}

export interface Ended {
  hands: Hand[];
  winner: Seat;
  loser: Seat;
  moved: number;
}

export interface State {
  tally: RoundTally;
  turn: Reroll;
  /** Hands finished this round, in turn order. */
  hands: Hand[];
  last: Ended | null;
}

export const usualRounds = (seats: number) => (seats <= 2 ? 10 : seats === 3 ? 8 : 6);

export function start(seats: number, tokens: number): State {
  return {
    tally: startRounds(seats, { rounds: usualRounds(seats), start: tokens, stop: 0 }),
    turn: dice.start(),
    hands: [],
    last: null,
  };
}

const high = (d: readonly number[]) => d.slice().sort((a, b) => b - a);
const RANK: Record<string, number> = {};
HANDS.forEach((h, i) => {
  RANK[h] = i;
});

/** 0 for the weakest hand, 55 for 4-2-1. */
export const rankOf = (d: readonly number[]) => RANK[high(d).join('')];

export type Kind = 'top' | 'aces' | 'pair' | 'triple' | 'run' | 'plain';

export function read(d: readonly number[]): { kind: Kind; worth: number; face: number } {
  const [a, b, c] = high(d);
  if (a === 4 && b === 2 && c === 1) return { kind: 'top', worth: 8, face: 4 };
  if (a === 1) return { kind: 'aces', worth: 7, face: 1 };
  if (b === 1) return { kind: 'pair', worth: a, face: a };
  if (a === c) return { kind: 'triple', worth: a, face: a };
  if (a === b + 1 && b === c + 1) return { kind: 'run', worth: 2, face: a };
  return { kind: 'plain', worth: 1, face: a };
}

/** The dice in reading order. */
export function ordered(d: readonly number[]) {
  const [a, b, c] = high(d);
  return read(d).kind === 'pair' ? [b, c, a] : [a, b, c];
}
export const short = (d: readonly number[]) => ordered(d).join('-');

const WORTH = HANDS.map((h) => read(h.split('').map(Number)).worth);

const MANY = ['', 'ones', 'twos', 'threes', 'fours', 'fives', 'sixes'];
export function nameOf(d: readonly number[]) {
  const { kind, face } = read(d);
  if (kind === 'top') return '4-2-1!';
  if (kind === 'aces') return 'Three ones';
  if (kind === 'pair') return `Two ones and a ${face}`;
  if (kind === 'triple') return `Three ${MANY[face]}`;
  if (kind === 'run') return 'Straight';
  return short(d);
}

/** Higher wins. Equal hands go to fewer rolls, then to whoever played first. */
const edge = (rank: number, rolls: number, order: number) =>
  rank * 100 + (ROLLS - rolls) * 10 + (9 - order);
const power = (h: Hand, order: number) => edge(rankOf(h.dice), h.rolls, order);

export function standing(hands: readonly Hand[]) {
  let top = 0;
  let low = 0;
  hands.forEach((h, i) => {
    if (power(h, i) > power(hands[top], top)) top = i;
    if (power(h, i) < power(hands[low], low)) low = i;
  });
  return { top: hands[top], low: hands[low] };
}

export function roll(s: State, keep: unknown, random: Random) {
  dice.roll(s.turn, keep, random);
  if (!rollsLeft(s.turn) || read(s.turn.dice).kind === 'top') stop(s);
}

export function stop(s: State) {
  if (!s.turn.dice.length) refuse('Roll first');
  const t = s.tally;
  s.hands.push({ seat: t.turn, dice: s.turn.dice, rolls: s.turn.rolls });
  if (s.hands.length < t.scores.length) {
    endTurn(t);
    dice.reset(s.turn, s.hands[0].rolls);
    return;
  }
  const { top, low } = standing(s.hands);
  const moved = handOver(t, top.seat, low.seat, read(top.dice).worth);
  s.last = { hands: s.hands, winner: top.seat, loser: low.seat, moved };
  s.hands = [];
  endTurn(t, low.seat);
  dice.reset(s.turn);
}

// Bots

/** Indexes of the dice showing `faces`. */
function indexes(d: readonly number[], faces: string) {
  const out: number[] = [];
  for (const f of faces) out.push(d.findIndex((v, i) => v === Number(f) && !out.includes(i)));
  return out;
}

/** What finishing on hand `rank` is likely to be worth at this table. */
function worthNow(s: State, rolls: number) {
  const t = s.tally;
  const order = s.hands.length;
  const after = t.scores.length - order - 1;
  const limit = order ? s.turn.limit : rolls;
  const below = BELOW[limit - 1];
  const mine = t.scores[t.turn];
  const { top, low } = standing(s.hands);
  const hi = order ? power(top, s.hands.indexOf(top)) : -1;
  const lo = order ? power(low, s.hands.indexOf(low)) : 1e9;
  const stake = order ? Math.min(read(top.dice).worth, t.scores[top.seat]) : 2;
  return (rank: number) => {
    const p = edge(rank, rolls, order);
    const under = below[rank] / 100;
    const win = p > hi ? under ** after : 0;
    const lose = p < lo ? (1 - under) ** after : 0;
    const shed = Math.min(WORTH[rank], mine);
    return win * (shed + (shed === mine ? 2 : 0.5)) - lose * Math.max(stake, after ? 2 : 0);
  };
}

export type Play = ['roll', number[]] | ['stop'];

export function choose(s: State, strength: Strength, random: Random): Play {
  const d = s.turn.dice;
  if (!d.length) return ['roll', []];
  const left = rollsLeft(s.turn);
  const rank = rankOf(d);
  const { kind } = read(d);
  const generic = indexes(d, (left > 1 ? KEEP_TWO : KEEP_ONE)[rank]);
  const go = (keep: number[]): Play => ['roll', keep];

  if (strength === 'easy') {
    if (kind !== 'plain' || random.next() < 0.25) return ['stop'];
    const ones = d.flatMap((v, i) => (v === 1 ? [i] : []));
    return go(ones.length ? ones : [d.indexOf(Math.max(...d))]);
  }
  const { top, low } = standing(s.hands);
  const opening = !s.hands.length;
  if (strength === 'medium') {
    if (opening) return kind === 'plain' ? go(generic) : ['stop'];
    const beaten = rank > rankOf(top.dice);
    if (beaten && kind !== 'plain') return ['stop'];
    if (rank > rankOf(low.dice) && (kind !== 'plain' || rank > 30)) return ['stop'];
    return go(generic);
  }

  const now = worthNow(s, s.turn.rolls);
  const next = worthNow(s, s.turn.rolls + 1);
  const stay = now(rank);
  const options = keepSets(d, 0, 2).map((keep) => {
    const kept = keep.map((i) => d[i]);
    let v = 0;
    for (const o of rerollOdds(kept, 3 - kept.length, rankOf)) {
      // A further roll lifts weak hands, as the table of odds says.
      const lift = left > 1 ? Math.max(0, (ONCE[o.value] - STAND[o.value]) / 100) : 0;
      v += o.p * (next(o.value) + lift * 0.8);
    }
    return { keep, v };
  });
  const best = bestOf(options, (o) => o.v)!;
  if (opening && left > 1 && TWICE[rank] - STAND[rank] > 150 && kind === 'plain')
    return go(generic);
  return best.v > stay + 0.02 ? go(best.keep) : ['stop'];
}
