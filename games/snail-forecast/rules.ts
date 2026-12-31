import { type Random, type Result, refuse, type Seat, seatOrder, stepAlong } from 'zolvery';

export const NAMES = ['Swirl', 'Dot', 'Stripe', 'Zigzag'];
export const SNAILS = NAMES.length;
/** The finish. Snails start on the first few steps. */
export const FINISH = 14;
export const OFFERS = 3;
export const RACES = 2;
/** Steps in each row of the winding track. */
export const ROW = 5;
/** What a forecast is worth once the leader reaches each step. */
export const TIERS: readonly { from: number; worth: number }[] = [
  { from: 0, worth: 10 },
  { from: 5, worth: 8 },
  { from: 10, worth: 6 },
];
/** Once the leader gets here, everyone still undecided must forecast before moving. */
export const DEADLINE = 10;

/** A snail and how many steps it moves. */
export type Step = [snail: number, steps: number];

export interface Forecast {
  snail: number;
  worth: number;
}

export interface Track {
  /** The step each snail is on. */
  at: number[];
  /** How many snails are under each one. */
  up: number[];
}

export interface Race extends Track {
  /** Each seat's forecast, or null. */
  calls: (Forecast | null)[];
}

export interface Finished extends Race {
  points: number[];
}

export type News =
  | { by: Seat; call: number; worth: number }
  | { by: Seat; snail: number; from: number; to: number; riders: number[] };

export interface State extends Race {
  /** Races in this match. */
  races: number;
  /** Races finished so far. */
  done: Finished[];
  turn: Seat;
  /** Moves played in this race. */
  moves: number;
  /** The moves on offer now and on the next turn. */
  offer: Step[];
  next: Step[];
  last: News | null;
}

/** How many players may forecast the same snail. */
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

/** 0 for the leader. The snail on top of a stack is ahead. */
export function placeOf(t: Track, snail: number) {
  const k = t.at[snail] * 8 + t.up[snail];
  let n = 0;
  for (let i = 0; i < t.at.length; i++) if (t.at[i] * 8 + t.up[i] > k) n++;
  return n;
}
export const order = (t: Track) =>
  t.at.map((_, i) => i).sort((a, b) => placeOf(t, a) - placeOf(t, b));

/** Snails on one step, bottom first. */
export const stackAt = (t: Track, step: number) =>
  t.at.flatMap((a, i) => (a === step ? [i] : [])).sort((a, b) => t.up[a] - t.up[b]);

export const ridersOf = (t: Track, snail: number) => stackAt(t, t.at[snail]).slice(t.up[snail] + 1);

/** Moves a snail and everyone on its back onto the top of the step it reaches. */
export function crawl(t: Track, snail: number, steps: number) {
  const from = t.at[snail];
  const base = t.up[snail];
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
export const earned = (r: Race, seat: Seat) => {
  const c = r.calls[seat];
  return c ? payout(placeOf(r, c.snail), c.worth) : 0;
};

export const backers = (r: Race, snail: number): Seat[] =>
  r.calls.flatMap((c, i) => (c?.snail === snail ? [i] : []));
export const isOpen = (r: Race, snail: number) => backers(r, snail).length < room(r.calls.length);
/** Taken off a forecast that joins another player's snail. */
export const JOIN = 2;
/** What a forecast of this snail is worth now. */
export const worthFor = (r: Race, snail: number) =>
  worth(r) - (backers(r, snail).length ? JOIN : 0);
export const open = (r: Race) => r.at.flatMap((_, i) => (isOpen(r, i) ? [i] : []));

export const over = (s: State) => s.done.length >= s.races;
export const mustCall = (s: State) => !s.calls[s.turn] && leader(s) >= DEADLINE;

export function scores(s: State) {
  return s.calls.map((_, i) => s.done.reduce((sum, r) => sum + r.points[i], 0));
}

/** One move for each of several different snails. */
export function deal(random: Random): Step[] {
  const left = seatOrder(SNAILS);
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
  const t: Track = { at: Array(SNAILS).fill(0), up: Array(SNAILS).fill(0) };
  random.shuffle(seatOrder(SNAILS)).forEach((snail, i) => {
    t.at[snail] = i >> 1;
    t.up[snail] = i & 1;
  });
  return t;
}

function begin(
  seats: number,
  races: number,
  done: Finished[],
  random: Random,
  last: News | null,
): State {
  return {
    ...lineup(random),
    calls: Array(seats).fill(null),
    races,
    done,
    turn: done.length % seats,
    moves: 0,
    offer: deal(random),
    next: deal(random),
    last,
  };
}

export const start = (seats: number, random: Random, races = RACES) =>
  begin(seats, races, [], random, null);

const index = (v: unknown, n: number): v is number =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) < n;

export function forecast(s: State, snail: unknown) {
  if (over(s)) refuse('The races are over');
  if (!index(snail, s.at.length)) refuse('Choose a snail');
  if (s.calls[s.turn]) refuse('You already made your forecast');
  if (!isOpen(s, snail)) refuse(`${NAMES[snail]} is already taken`);
  const w = worthFor(s, snail);
  s.calls[s.turn] = { snail, worth: w };
  s.last = { by: s.turn, call: snail, worth: w };
}

export function advance(s: State, i: unknown, random: Random): State {
  if (over(s)) refuse('The races are over');
  if (!index(i, s.offer.length)) refuse('Choose one of the moves');
  if (mustCall(s)) refuse('Make your forecast first');
  const [snail, steps] = s.offer[i];
  const from = s.at[snail];
  const riders = ridersOf(s, snail);
  const to = crawl(s, snail, steps);
  s.last = { by: s.turn, snail, from, to, riders };
  s.moves++;
  if (to < FINISH) {
    s.turn = (s.turn + 1) % s.calls.length;
    s.offer = s.next;
    s.next = deal(random);
    return s;
  }
  const race: Finished = {
    at: s.at,
    up: s.up,
    calls: s.calls,
    points: s.calls.map((_, seat) => earned(s, seat)),
  };
  const done = [...s.done, race];
  if (done.length < s.races) return begin(s.calls.length, s.races, done, random, s.last);
  return { ...s, done, offer: [], next: [] };
}

export function outcome(s: State): Result | null {
  if (!over(s)) return null;
  const total = scores(s);
  const top = Math.max(...total);
  const tied = seatOrder(total.length).filter((i) => total[i] === top);
  if (tied.length === 1) return { winners: tied, label: `${top} points` };
  const hits = (i: Seat) =>
    s.done.filter((r) => r.calls[i] && placeOf(r, r.calls[i]!.snail) === 0).length;
  const most = (among: Seat[], by: (i: Seat) => number) => {
    const m = Math.max(...among.map(by));
    return among.filter((i) => by(i) === m);
  };
  const sharp = most(tied, hits);
  if (sharp.length === 1)
    return { winners: sharp, label: `Tied on ${top}, won with more winning forecasts` };
  const final = s.done[s.done.length - 1].points;
  const winners = most(sharp, (i) => final[i]);
  return {
    winners,
    label:
      winners.length === 1
        ? `Tied on ${top}, won with a better last race`
        : `Tied on ${top} points`,
  };
}
