// The rules of Raft Astray, shared by the engine, the computer players, and the view.
import {
  forTable,
  generate,
  hiddenRoles,
  isSeat,
  type Random,
  type Result,
  readStatement,
  refuse,
  type Seat,
  type Settings,
  seatOrder,
} from 'zolvery';
import { type Braid, braid, netOf, upstream } from './braid';

export type Role = 'rafter' | 'smuggler';
export const cast = hiddenRoles<Role, Role>({
  sides: { rafter: 'rafter', smuggler: 'smuggler' },
  sees: (viewer, other) => (viewer === 'smuggler' && other === 'smuggler' ? other : null),
});

export type Current = 'left' | 'right' | 'drift';
export const CURRENTS: readonly Current[] = ['left', 'right', 'drift'];

export interface Table {
  smugglers: number;
  /** Forks on the longest way down. */
  length: number;
  /** How often the strong current pulls toward the cove. */
  pull: number;
  /** The chance of reaching home that maps aim for, at the pace in `PACE`. */
  aim: number;
}

const TABLES: Record<number, Table> = {
  4: { smugglers: 1, length: 7, pull: 0.85, aim: 0.55 },
  5: { smugglers: 2, length: 7, pull: 0.3, aim: 0.88 },
  6: { smugglers: 2, length: 7, pull: 0.75, aim: 0.7 },
  7: { smugglers: 2, length: 7, pull: 0.75, aim: 0.63 },
};
export const tableFor = (seats: number) => forTable(TABLES, seats);

/** Cards of each kind in a full deck. */
export const COPIES = 4;
export const deckOf = (): Current[] => CURRENTS.flatMap((c) => Array<Current>(COPIES).fill(c));

// The river

export interface River extends Braid {
  /** Which mouth is home: 0 left, 1 right. */
  home: number;
  /** The channel the strong current takes at each fork: 0 left, 1 right. */
  flow: number[];
}

/** How often a table is assumed to take the better channel, for judging maps. */
const PACE = 0.72;

export const mouthAt = (r: River, side: number) => r.forks.length - 2 + side;
export const isMouth = (r: River, at: number) => r.forks[at].down.length === 0;
export const owner = (r: River, at: number): Role =>
  at === mouthAt(r, r.home) ? 'rafter' : 'smuggler';

/** The channel a card takes at a fork. */
export const sideOf = (r: River, at: number, c: Current) =>
  c === 'left' ? 0 : c === 'right' ? 1 : r.flow[at];

/** How much likelier the better channel is when the strong current runs that way. */
const PUSH = 0.1;

/** How often the better channel is taken at a fork. */
const pace = (r: River, i: number, good: number) =>
  r.flow.length ? PACE + (r.flow[i] === good ? PUSH : -PUSH) : PACE;

/** The chance of reaching home from each place. */
export function chances(r: River): number[] {
  return upstream<number>(
    r,
    (i) => (i === r.home ? 1 : 0),
    (d, i) => {
      const good = d[0] >= d[1] ? 0 : 1;
      const q = pace(r, i, good);
      return q * d[good] + (1 - q) * d[1 - good];
    },
  );
}

/** The better channel for rafters at a fork. */
export const better = (r: River, odds: readonly number[], at: number) => {
  const [a, b] = r.forks[at].down;
  return odds[a] >= odds[b] ? 0 : 1;
};

/** How much a channel gains or costs the rafters, against the other one. */
export function swing(r: River, odds: readonly number[], at: number, side: number) {
  const d = r.forks[at].down;
  return odds[d[side]] - odds[d[1 - side]];
}

/** Below this, the two channels count as much the same. */
export const SLIGHT = 0.06;

/** Which harbor a channel at a fork favors, or null when both are much the same. */
export function lean(r: River, odds: readonly number[], at: number, side: number): Role | null {
  const gain = swing(r, odds, at, side);
  return gain >= SLIGHT ? 'rafter' : gain <= -SLIGHT ? 'smuggler' : null;
}

function shape(g: Braid, home: number, pull: number, random: Random | null): River {
  const r: River = { ...g, home, flow: g.forks.map(() => 0) };
  const odds = chances({ ...r, flow: [] });
  r.flow = r.forks.map((f, i) => {
    if (!f.down.length) return 0;
    const good = better(r, odds, i);
    const away = random ? random.next() < pull : i % 3 !== 2;
    return away ? 1 - good : good;
  });
  // Turn a current around wherever that gives a dull fork a better side.
  const dull = () => {
    const now = chances(r);
    let n = 0;
    r.forks.forEach((f, i) => {
      if (f.down.length && Math.abs(swing(r, now, i, 0)) < SLIGHT) n += i === 0 ? 3 : 1;
    });
    return n;
  };
  let worst = dull();
  for (let i = r.forks.length - 3; i > 0 && worst > 0; i--) {
    r.flow[i] = 1 - r.flow[i];
    const n = dull();
    if (n < worst) worst = n;
    else r.flow[i] = 1 - r.flow[i];
  }
  return r;
}

/** Fewest forks on any way down, so that no trip ends at once. */
export const SHORTEST = 4;

/** Forks on the shortest way down from the spring. */
export const shortest = (r: Braid) =>
  upstream<number>(
    r,
    () => 0,
    (d) => 1 + Math.min(d[0], d[1]),
  )[0];

function judge(r: River, t: Table) {
  const odds = chances(r);
  const left = (i: number) => {
    const good = better(r, odds, i);
    return good === 0 ? pace(r, i, good) : 1 - pace(r, i, good);
  };
  const seen = netOf(r).odds(0, (e) => (e % 2 ? 1 - left(e >> 1) : left(e >> 1))).points;
  let turns = 0;
  let cost = 0;
  r.forks.forEach((f, i) => {
    if (!f.down.length) return;
    turns += seen[i];
    const gap = Math.abs(swing(r, odds, i, 0));
    // Every fork should matter, and none near the spring should settle the trip.
    if (gap < SLIGHT) cost += 0.2 + seen[i] * 1.5;
    if (f.row < 2) cost += seen[i] * Math.max(0, gap - 0.3) * 3;
  });
  return (
    -Math.abs(odds[0] - t.aim) * 6 -
    Math.max(0, t.length - 1.5 - turns) -
    cost -
    Math.max(0, r.forks.length - 14) * 0.1
  );
}

export function makeRiver(seats: number, random: Random): River {
  const t = tableFor(seats);
  const home = random.int(0, 1);
  return generate<River>(random, {
    make: (r) =>
      shape(braid(r, t.length, { shortest: SHORTEST, lean: r.next() * 2 - 1 }), home, t.pull, r),
    score: (r) => judge(r, t),
    tries: 24,
    fallback: () => shape(braid(random, t.length, { shortest: SHORTEST }), home, t.pull, null),
  });
}

// State

export type Phase = 'pick' | 'discard' | 'steer' | 'talk' | 'over';

/** One fork passed. */
export interface Leg {
  captain: Seat;
  pilot: Seat;
  from: number;
  to: number;
  card: Current;
  /** The three cards drawn. Views keep them only for the captain. */
  drawn: Current[] | null;
  /** The two cards passed on. Views keep them only for the captain and pilot. */
  passed: Current[] | null;
  /** What the pilot and the captain said the other passed card was. */
  pilotSaid: Current | null;
  captainSaid: Current | null;
}

interface Common {
  seats: number;
  phase: Phase;
  talk: boolean;
  river: River;
  at: number;
  captain: Seat;
  /** -1 until chosen. */
  pilot: Seat;
  /** Cards left in the deck. */
  stock: number;
  winner: Role | null;
}

export interface State extends Common {
  roles: Role[];
  deck: Current[];
  drawn: Current[];
  passed: Current[];
  legs: Leg[];
  queue: Seat[];
}

export interface View extends Common {
  roles: (Role | null)[];
  /** The cards this seat holds now. */
  hand: Current[];
  legs: Leg[];
  /** Who speaks now, or -1. */
  speaker: Seat;
}

const sorted = (cards: readonly Current[]) =>
  cards.slice().sort((a, b) => CURRENTS.indexOf(a) - CURRENTS.indexOf(b));

export function setup(n: number, settings: Settings, random: Random): State {
  const t = tableFor(n);
  const deck = random.shuffle(deckOf());
  return {
    seats: n,
    phase: 'pick',
    talk: settings.talk !== 'aloud',
    river: makeRiver(n, random),
    at: 0,
    captain: random.int(0, n - 1),
    pilot: -1,
    stock: deck.length,
    winner: null,
    roles: cast.deal(n, Array<Role>(t.smugglers).fill('smuggler'), 'rafter', random),
    deck,
    drawn: [],
    passed: [],
    legs: [],
    queue: [],
  };
}

export function turn(s: State): Seat[] {
  if (s.phase === 'pick' || s.phase === 'discard') return [s.captain];
  if (s.phase === 'steer') return [s.pilot];
  if (s.phase === 'talk') return s.queue.slice(0, 1);
  return [];
}

/** Who may pilot this round. The last pair rests, or only the last pilot at a table of four. */
export function pilots(s: { seats: number; captain: Seat; legs: readonly Leg[] }): Seat[] {
  const last = s.legs[s.legs.length - 1];
  return seatOrder(s.seats).filter(
    (i) => i !== s.captain && (!last || (i !== last.pilot && (s.seats < 5 || i !== last.captain))),
  );
}

export function pick(s: State, who: unknown, random: Random) {
  if (s.phase !== 'pick') refuse('A pilot is already chosen');
  if (!isSeat(who, s.seats) || who === s.captain) refuse('Choose another player to steer');
  if (!pilots(s).includes(who)) refuse('That player is resting after the last fork');
  if (s.deck.length < 3) s.deck = random.shuffle(deckOf());
  s.drawn = sorted(s.deck.splice(0, 3));
  s.stock = s.deck.length;
  s.pilot = who;
  s.phase = 'discard';
}

function take(cards: readonly Current[], i: unknown): [Current, Current[]] {
  if (!Number.isInteger(i) || (i as number) < 0 || (i as number) >= cards.length)
    refuse('Choose one of your cards');
  const rest = cards.slice();
  const [c] = rest.splice(i as number, 1);
  return [c, rest];
}

export function discard(s: State, i: unknown) {
  if (s.phase !== 'discard') refuse('There are no cards to pass');
  s.passed = take(s.drawn, i)[1];
  s.phase = 'steer';
}

function next(s: State) {
  s.captain = (s.captain + 1) % s.seats;
  s.pilot = -1;
  s.phase = 'pick';
}

export function steer(s: State, i: unknown) {
  if (s.phase !== 'steer') refuse('Nobody is steering now');
  const [card] = take(s.passed, i);
  const from = s.at;
  const side = sideOf(s.river, from, card);
  const to = s.river.forks[from].down[side];
  s.legs.push({
    captain: s.captain,
    pilot: s.pilot,
    from,
    to,
    card,
    drawn: s.drawn,
    passed: s.passed,
    pilotSaid: null,
    captainSaid: null,
  });
  s.drawn = [];
  s.passed = [];
  s.at = to;
  if (isMouth(s.river, to)) {
    s.winner = owner(s.river, to);
    s.phase = 'over';
  } else if (s.talk && lean(s.river, chances(s.river), from, side) === 'smuggler') {
    // A turn toward the cove calls for an explanation.
    s.phase = 'talk';
    s.queue = [s.pilot, s.captain];
  } else next(s);
}

export function speak(s: State, seat: Seat, given: unknown) {
  if (s.phase !== 'talk' || s.queue[0] !== seat) refuse('It is not your turn to talk');
  const said = readStatement(given).card ?? null;
  if (said !== null && !CURRENTS.includes(said)) refuse('There is no such card');
  const leg = s.legs[s.legs.length - 1];
  if (seat === leg.pilot) leg.pilotSaid = said;
  else leg.captainSaid = said;
  s.queue.shift();
  if (!s.queue.length) next(s);
}

/** The passed card that wasn't played. */
export function other(leg: Leg): Current | null {
  if (!leg.passed) return null;
  return leg.passed[0] === leg.card ? leg.passed[1] : leg.passed[0];
}

export function end(s: State): Result | null {
  if (!s.winner) return null;
  return cast.win(
    s.roles,
    s.winner,
    s.winner === 'rafter'
      ? 'The rafters brought the raft home'
      : 'The smugglers steered the raft into their cove',
  );
}

export function view(s: State, seat: Seat | null): View {
  const { roles, deck, drawn, passed, legs, queue, ...rest } = s;
  const over = s.phase === 'over';
  let hand: Current[] = [];
  if (s.phase === 'discard' && seat === s.captain) hand = drawn;
  if (s.phase === 'steer' && (seat === s.pilot || seat === s.captain)) hand = passed;
  return {
    ...rest,
    roles: cast.see(roles, seat, over),
    hand,
    legs: over
      ? legs
      : legs.map((l) => ({
          ...l,
          drawn: seat === l.captain ? l.drawn : null,
          passed: seat === l.captain || seat === l.pilot ? l.passed : null,
        })),
    speaker: queue.length ? queue[0] : -1,
  };
}
