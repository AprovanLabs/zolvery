import { type Random, type Result, refuse, type Seat, seatOrder, stepAlong } from 'zolvery';

export const NAMES = ['Curl', 'Pebble', 'Slate', 'Flint'];
export const STONES = NAMES.length;
/** The finish. Stones start on the first few steps. */
export const FINISH = 14;
export const OFFERS = 3;
export const ROUNDS = 2;
/** Steps in each row of the winding track. */
export const ROW = 5;
export const rowOf = (step: number) => Math.floor(step / ROW);
/** Every other row runs right to left. */
export const leftward = (step: number) => rowOf(step) % 2 === 1;
export const colOf = (step: number) => (leftward(step) ? ROW - 1 - (step % ROW) : step % ROW);
/** What a call is worth once the leader reaches each step. */
export const TIERS: readonly { from: number; worth: number }[] = [
  { from: 0, worth: 10 },
  { from: 5, worth: 8 },
  { from: 10, worth: 6 },
];
/** Once the leader gets here, everyone still undecided must call before moving. */
export const DEADLINE = 10;

/** A stone and how many steps it moves. */
export type Step = [stone: number, steps: number];

export interface Call {
  stone: number;
  worth: number;
}

export interface Track {
  /** The step each stone is on. */
  at: number[];
  /** How many stones are under each one. */
  up: number[];
}

export interface Round extends Track {
  /** Each seat's call, or null. */
  calls: (Call | null)[];
}

export interface Finished extends Round {
  points: number[];
}

export type News =
  | { by: Seat; call: number; worth: number }
  | { by: Seat; stone: number; from: number; to: number; load: number[] };

export interface State extends Round {
  /** Rounds in this match. */
  rounds: number;
  /** Rounds finished so far. */
  done: Finished[];
  turn: Seat;
  /** Moves played in this round. */
  moves: number;
  /** The moves on offer now and on the next turn. */
  offer: Step[];
  next: Step[];
  last: News | null;
}

/** How many players may call the same stone. */
export const room = (seats: number) => (seats > 2 ? 2 : 1);

export function leader(t: Track) {
  let top = 0;
  for (let i = 0; i < t.at.length; i++) if (t.at[i] > top) top = t.at[i];
  return top;
}

export function worthAt(step: number) {
  let w = TIERS[0].worth;
  for (const t of TIERS) if (step >= t.from) w = t.worth;
  return w;
}
export const worth = (t: Track) => worthAt(leader(t));

/** 0 for the leader. The stone on top of a stack is ahead. */
export function placeOf(t: Track, stone: number) {
  const k = t.at[stone] * 8 + t.up[stone];
  let n = 0;
  for (let i = 0; i < t.at.length; i++) if (t.at[i] * 8 + t.up[i] > k) n++;
  return n;
}
export const order = (t: Track) =>
  t.at.map((_, i) => i).sort((a, b) => placeOf(t, a) - placeOf(t, b));

/** Stones on one step, bottom first. */
export const stackAt = (t: Track, step: number) =>
  t.at.flatMap((a, i) => (a === step ? [i] : [])).sort((a, b) => t.up[a] - t.up[b]);

export const above = (t: Track, stone: number) => stackAt(t, t.at[stone]).slice(t.up[stone] + 1);

/** Moves a stone and those stacked on it onto the top of the step it reaches. */
export function slide(t: Track, stone: number, steps: number) {
  const from = t.at[stone];
  const base = t.up[stone];
  const to = stepAlong(from, steps, FINISH, false);
  let under = 0;
  for (let i = 0; i < t.at.length; i++) if (t.at[i] === to) under++;
  for (let i = 0; i < t.at.length; i++)
    if (t.at[i] === from && t.up[i] >= base) {
      t.at[i] = to;
      t.up[i] += under - base;
    }
  return to;
}

export const copy = (t: Track): Track => ({ at: t.at.slice(), up: t.up.slice() });

export function payout(place: number, w: number) {
  return place === 0 ? w : place === 1 ? w / 2 : 0;
}
export const earned = (r: Round, seat: Seat) => {
  const c = r.calls[seat];
  return c ? payout(placeOf(r, c.stone), c.worth) : 0;
};

export const backers = (r: Round, stone: number): Seat[] =>
  r.calls.flatMap((c, i) => (c?.stone === stone ? [i] : []));
export const isOpen = (r: Round, stone: number) => backers(r, stone).length < room(r.calls.length);
/** Taken off a call that joins another player's stone. */
export const JOIN = 2;
/** What a call of this stone is worth now. */
export const worthFor = (r: Round, stone: number) =>
  worth(r) - (backers(r, stone).length ? JOIN : 0);
export const open = (r: Round) => r.at.flatMap((_, i) => (isOpen(r, i) ? [i] : []));

export const over = (s: State) => s.done.length >= s.rounds;
export const mustCall = (s: State) => !s.calls[s.turn] && leader(s) >= DEADLINE;

export function scores(s: State) {
  return s.calls.map((_, i) => s.done.reduce((sum, r) => sum + r.points[i], 0));
}

/** One move for each of several different stones. */
export function deal(random: Random): Step[] {
  const left = seatOrder(STONES);
  const out: Step[] = [];
  for (let i = 0; i < OFFERS; i++) {
    const j = random.int(0, left.length - 1);
    out.push([left[j], random.int(1, 3)]);
    left.splice(j, 1);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/** Two stacks of two on the first two steps. */
function lineup(random: Random): Track {
  const t: Track = { at: Array(STONES).fill(0), up: Array(STONES).fill(0) };
  random.shuffle(seatOrder(STONES)).forEach((stone, i) => {
    t.at[stone] = i >> 1;
    t.up[stone] = i & 1;
  });
  return t;
}

function begin(
  seats: number,
  rounds: number,
  done: Finished[],
  random: Random,
  last: News | null,
): State {
  return {
    ...lineup(random),
    calls: Array(seats).fill(null),
    rounds,
    done,
    turn: done.length % seats,
    moves: 0,
    offer: deal(random),
    next: deal(random),
    last,
  };
}

export const start = (seats: number, random: Random, rounds = ROUNDS) =>
  begin(seats, rounds, [], random, null);

const index = (v: unknown, n: number): v is number =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) < n;

export function call(s: State, stone: unknown) {
  if (over(s)) refuse('The match is over');
  if (!index(stone, s.at.length)) refuse('Choose a stone');
  if (s.calls[s.turn]) refuse('You already made your call');
  if (!isOpen(s, stone)) refuse(`${NAMES[stone]} is already taken`);
  const w = worthFor(s, stone);
  s.calls[s.turn] = { stone, worth: w };
  s.last = { by: s.turn, call: stone, worth: w };
}

export function advance(s: State, i: unknown, random: Random): State {
  if (over(s)) refuse('The match is over');
  if (!index(i, s.offer.length)) refuse('Choose one of the moves');
  if (mustCall(s)) refuse('Make your call first');
  const [stone, steps] = s.offer[i];
  const from = s.at[stone];
  const load = above(s, stone);
  const to = slide(s, stone, steps);
  s.last = { by: s.turn, stone, from, to, load };
  s.moves++;
  if (to < FINISH) {
    s.turn = (s.turn + 1) % s.calls.length;
    s.offer = s.next;
    s.next = deal(random);
    return s;
  }
  const round: Finished = {
    at: s.at,
    up: s.up,
    calls: s.calls,
    points: s.calls.map((_, seat) => earned(s, seat)),
  };
  const done = [...s.done, round];
  if (done.length < s.rounds) return begin(s.calls.length, s.rounds, done, random, s.last);
  return { ...s, done, offer: [], next: [] };
}

export function outcome(s: State): Result | null {
  if (!over(s)) return null;
  const total = scores(s);
  const top = Math.max(...total);
  const tied = seatOrder(total.length).filter((i) => total[i] === top);
  if (tied.length === 1) return { winners: tied, label: `${top} points` };
  const hits = (i: Seat) =>
    s.done.filter((r) => r.calls[i] && placeOf(r, r.calls[i]!.stone) === 0).length;
  const most = (among: Seat[], by: (i: Seat) => number) => {
    const m = Math.max(...among.map(by));
    return among.filter((i) => by(i) === m);
  };
  const sharp = most(tied, hits);
  if (sharp.length === 1)
    return { winners: sharp, label: `Tied on ${top}, won with more winning calls` };
  const final = s.done[s.done.length - 1].points;
  const winners = most(sharp, (i) => final[i]);
  return {
    winners,
    label:
      winners.length === 1
        ? `Tied on ${top}, won with a better last round`
        : `Tied on ${top} points`,
  };
}
