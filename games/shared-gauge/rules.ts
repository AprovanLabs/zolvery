// The rules of Shared Gauge, shared by the engine, the bots, and the view.
import {
  awaitingVotes,
  type Ballot,
  castVote,
  forTable,
  hasVoted,
  hiddenRoles,
  isSeat,
  privateVotes,
  type Random,
  refuse,
  seatOrder,
  votesBySeat,
  without,
} from 'zolvery';

export type Role = 'keeper' | 'thief';

/** Nobody knows anyone else's side. */
export const cast = hiddenRoles<Role, Role>({ sides: { keeper: 'keeper', thief: 'thief' } });

export const ROLE_NAMES: Record<Role, string> = { keeper: 'Keeper', thief: 'Thief' };

export const ROUNDS = 3;
/** Cards one player may give in a round. */
export const MOST_GIVEN = 2;
export const HAND = 3;

export const sum = (cards: readonly number[]) => {
  let t = 0;
  for (const c of cards) t += c;
  return t;
};

/** `+3`, `0`, or `−2`. */
export const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

/** The hands that can make each total. */
const HANDS: Record<number, number[][]> = {
  [-4]: [
    [-2, -2, 0],
    [-2, -1, -1],
  ],
  [-3]: [
    [-2, -1, 0],
    [-2, -2, 1],
  ],
  [-2]: [
    [-2, -1, 1],
    [-1, -1, 0],
  ],
  [-1]: [
    [-2, 0, 1],
    [-1, -1, 1],
  ],
  0: [
    [-1, 0, 1],
    [-1, -1, 2],
  ],
  1: [
    [-1, 1, 1],
    [-1, 0, 2],
  ],
  2: [
    [0, 1, 1],
    [-1, 1, 2],
  ],
  3: [
    [0, 1, 2],
    [0, 0, 3],
  ],
  4: [
    [0, 2, 2],
    [1, 1, 2],
  ],
};

export interface Table {
  thieves: number;
  /** Where the gauge starts. */
  start: number;
  /** Where the gauge is full. Empty is 0. */
  top: number;
  /** Cards given in each round. */
  draws: number;
  /** The totals dealt each round, one per player. */
  totals: number[];
}

const TABLES: Record<number, Table> = {
  4: { thieves: 1, start: 4, top: 12, draws: 4, totals: [-4, -2, 0, 2] },
  5: { thieves: 2, start: 4, top: 17, draws: 5, totals: [-3, -1, 1, 2, 4] },
  6: { thieves: 2, start: 4, top: 18, draws: 5, totals: [-3, -2, -1, 1, 2, 3] },
};
export const tableFor = (n: number) => forTable(TABLES, n);
export const handsFor = (total: number): readonly number[][] => HANDS[total] ?? [];

export interface Draw {
  by: number;
  from: number;
  card: number;
}

export interface Round {
  /** The total each player claimed. Null until everyone has claimed. */
  claims: (number | null)[];
  draws: Draw[];
  /** Every card each player was dealt, highest first. Null where hidden. */
  hands: (number[] | null)[];
}

export type Phase = 'claim' | 'ask' | 'give';

export interface State {
  roles: Role[];
  gauge: number;
  phase: Phase;
  /** Who asks for a card. */
  asker: number;
  /** Who was asked, while they choose a card. */
  giver: number | null;
  /** The deals of every round, planned ahead so that luck evens out. */
  deals: number[][][];
  ballots: Ballot<number>[];
  rounds: Round[];
  winner: Role | null;
}

export interface View {
  roles: (Role | null)[];
  gauge: number;
  phase: Phase;
  asker: number;
  giver: number | null;
  /** Who has claimed this round. */
  ready: boolean[];
  /** The viewer's own claim while others are still choosing. */
  mine: number | null;
  rounds: Round[];
  winner: Role | null;
}

export const current = (s: { rounds: Round[] }) => s.rounds[s.rounds.length - 1];

/** The cards `seat` gave in a round, in order. */
export const given = (r: Round, seat: number) =>
  r.draws.filter((d) => d.from === seat).map((d) => d.card);

/** What is left of a hand after `out` was given, or null if it never held those cards. */
export function remaining(hand: readonly number[], out: readonly number[]): number[] | null {
  let rest = hand.slice();
  for (const c of out) {
    if (!rest.includes(c)) return null;
    rest = without(rest, c);
  }
  return rest;
}

/** What could be left in a hand of `total` after `out` was given. */
export function couldHold(total: number, out: readonly number[]): number[][] {
  const res: number[][] = [];
  for (const h of handsFor(total)) {
    const rest = remaining(h, out);
    if (rest) res.push(rest);
  }
  return res;
}

/** Whether `seat` gave a lower card than one they still held. */
export function heldBack(hand: readonly number[], out: readonly number[]) {
  let rest = hand.slice();
  for (const c of out) {
    if (c < Math.max(...rest)) return true;
    rest = without(rest, c);
  }
  return false;
}

/** Picks the most even of a few random plans, so no player is dealt only high or low hands. */
function plan(n: number, random: Random): number[][][] {
  const { totals } = tableFor(n);
  const ranks = totals.map((_, i) => i);
  const even = (ROUNDS * (totals.length - 1)) / 2;
  let best: number[][] = [];
  let least = Infinity;
  for (let k = 0; k < 8; k++) {
    const d: number[][] = [];
    for (let r = 0; r < ROUNDS; r++) d.push(random.shuffle(ranks));
    let spread = 0;
    for (let i = 0; i < n; i++) {
      const off = sum(d.map((x) => x[i])) - even;
      spread += off * off;
    }
    if (spread < least) {
      least = spread;
      best = d;
    }
  }
  return best.map((d) =>
    d.map((g) =>
      random
        .pick(HANDS[totals[g]])
        .slice()
        .sort((a, b) => b - a),
    ),
  );
}

function open(s: State) {
  s.rounds.push({
    claims: s.roles.map(() => null),
    draws: [],
    hands: s.deals[s.rounds.length].map((h) => h.slice()),
  });
  s.ballots = [];
  s.phase = 'claim';
  s.giver = null;
}

export function setup(n: number, random: Random): State {
  const t = tableFor(n);
  const s: State = {
    roles: cast.deal(n, Array<Role>(t.thieves).fill('thief'), 'keeper', random),
    gauge: t.start,
    phase: 'claim',
    asker: random.int(0, n - 1),
    giver: null,
    deals: plan(n, random),
    ballots: [],
    rounds: [],
    winner: null,
  };
  open(s);
  return s;
}

export function turn(s: State): number[] {
  if (s.phase === 'claim') return awaitingVotes(s.ballots, seatOrder(s.roles.length));
  return [s.phase === 'give' ? s.giver! : s.asker];
}

export function claim(s: State, seat: number, total: unknown) {
  if (s.phase !== 'claim') refuse('Everyone has already claimed');
  const n = s.roles.length;
  if (typeof total !== 'number' || !tableFor(n).totals.includes(total))
    refuse('Claim one of the totals in play');
  castVote(s.ballots, seat, total);
  if (turn(s).length) return;
  current(s).claims = votesBySeat(s.ballots, n);
  s.ballots = [];
  s.phase = 'ask';
}

export const canAsk = (r: Round, me: number, from: number) =>
  from !== me && given(r, from).length < MOST_GIVEN;

export function ask(s: State, seat: number, from: unknown) {
  if (s.phase !== 'ask') refuse('It is not time to choose a player');
  if (!isSeat(from, s.roles.length)) refuse('Choose a player');
  if (from === seat) refuse('Choose another player');
  if (!canAsk(current(s), seat, from)) refuse('That player has given two cards this round');
  s.giver = from;
  s.phase = 'give';
}

export function give(s: State, seat: number, card: unknown) {
  if (s.phase !== 'give' || s.giver !== seat) refuse('Nobody asked you for a card');
  const r = current(s);
  const left = remaining(r.hands[seat]!, given(r, seat))!;
  if (typeof card !== 'number' || !left.includes(card)) refuse("You don't hold that card");
  const t = tableFor(s.roles.length);
  r.draws.push({ by: s.asker, from: seat, card });
  s.gauge = Math.max(0, Math.min(t.top, s.gauge + card));
  s.asker = seat;
  s.giver = null;
  s.phase = 'ask';
  if (s.gauge >= t.top) s.winner = 'keeper';
  else if (s.gauge <= 0) s.winner = 'thief';
  else if (r.draws.length >= t.draws) {
    if (s.rounds.length >= ROUNDS) s.winner = 'thief';
    else open(s);
  }
}

export function view(s: State, me: number | null): View {
  const over = !!s.winner;
  return {
    roles: cast.see(s.roles, me, over),
    gauge: s.gauge,
    phase: s.phase,
    asker: s.asker,
    giver: s.giver,
    ready: s.roles.map((_, i) => hasVoted(s.ballots, i)),
    mine: privateVotes(s.ballots, me)[0]?.vote ?? null,
    rounds: s.rounds.map((r, k) => {
      const done = k < s.rounds.length - 1;
      return {
        claims: r.claims,
        draws: r.draws,
        // When a round ends, everyone who gave a card shows their hand.
        hands: r.hands.map((h, i) =>
          over || i === me || (done && r.draws.some((d) => d.from === i)) ? h : null,
        ),
      };
    }),
    winner: s.winner,
  };
}
