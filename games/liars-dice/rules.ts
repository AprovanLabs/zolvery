import {
  bestOf,
  type Random,
  type Result,
  refuse,
  rollDice,
  type Seat,
  type Strength,
  whim,
} from 'zolvery';

export const FACES = [2, 3, 4, 5, 6];
/** Players at the table when one person plays alone against the computer. */
export const SOLO_TABLE = 3;
export const DAILY_DICE = 4;

export interface Bid {
  seat: Seat;
  count: number;
  face: number;
}

export interface Shown {
  bid: Bid;
  caller: Seat;
  dice: number[][];
  found: number;
  loser: Seat;
}

interface Table {
  solo: boolean;
  start: number;
  round: number;
  turn: Seat;
  bids: Bid[];
  shown: Shown | null;
  /** Who has asked for the next round. */
  ready: boolean[];
  over: boolean;
  /** Varies how computer players lean from match to match. */
  mood: number;
}

export interface State extends Table {
  dice: number[][];
  /** Rolls for every round, fixed at the start. */
  deck: string[];
}

export interface View extends Table {
  dice: number[];
  left: number[];
}

export const counts = (die: number, face: number) => die === face || die === 1;
export const countOf = (dice: readonly number[], face: number) =>
  dice.filter((d) => counts(d, face)).length;
export const sum = (a: readonly number[]) => a.reduce((x, y) => x + y, 0);
export const top = (v: { bids: readonly Bid[] }): Bid | null => v.bids[v.bids.length - 1] ?? null;

/** The fewest dice a bid on `face` may name. */
export function least(bid: Bid | null, face: number) {
  if (!bid) return 1;
  return face > bid.face ? bid.count : bid.count + 1;
}

function rollFor(s: State, sizes: number[]) {
  const row = s.deck[s.round - 1];
  s.dice = sizes.map((n, i) =>
    Array.from({ length: n }, (_, k) => Number(row[i * 5 + k])).sort((a, b) => a - b),
  );
  s.bids = [];
  s.shown = null;
  s.ready = sizes.map(() => false);
}

export function start(seats: number, each: number, random: Random): State {
  const solo = seats === 1;
  const n = solo ? SOLO_TABLE : seats;
  const dice = each;
  const s: State = {
    solo,
    start: dice,
    round: 1,
    turn: 0,
    bids: [],
    shown: null,
    ready: [],
    over: false,
    mood: random.int(0, 1_000_000),
    dice: [],
    deck: Array.from({ length: n * dice }, () => rollDice(random, n * 5).join('')),
  };
  rollFor(
    s,
    Array.from({ length: n }, () => dice),
  );
  return s;
}

const after = (s: State, seat: Seat) => {
  let i = seat;
  do i = (i + 1) % s.dice.length;
  while (!s.dice[i].length);
  return i;
};

export const acting = (s: State): Seat[] => {
  if (!s.shown) return [s.turn];
  return s.ready.flatMap((r, i) => (r ? [] : [i]));
};

function place(s: State, seat: Seat, count: number, face: number) {
  s.bids.push({ seat, count, face });
  s.turn = after(s, seat);
}

function reveal(s: State, caller: Seat) {
  const bid = top(s)!;
  const found = sum(s.dice.map((d) => countOf(d, bid.face)));
  const loser = found >= bid.count ? caller : bid.seat;
  s.shown = { bid, caller, dice: s.dice, found, loser };
  s.dice = s.dice.map((d, i) => (i === loser ? d.slice(1) : d));
  const alive = s.dice.filter((d) => d.length).length;
  if (alive === 1 || (s.solo && !s.dice[0].length)) s.over = true;
  else if (s.solo) s.ready = s.dice.map((_, i) => i > 0);
}

function check(s: State, seat: Seat) {
  if (s.shown) refuse('This round is over');
  if (seat !== s.turn) refuse("It isn't your turn");
}

/** Lets the built-in rivals answer in a game played alone. */
function rivals(s: State, random: Random) {
  while (s.solo && !s.shown && s.turn !== 0) {
    const c = choose(see(s, s.turn), s.turn, 'hard', random);
    if (c) place(s, s.turn, c[0], c[1]);
    else reveal(s, s.turn);
  }
}

export function bid(s: State, seat: Seat, args: unknown, random: Random) {
  check(s, seat);
  if (!Array.isArray(args) || args.length !== 2) refuse('Choose a count and a face');
  const [count, face] = args;
  if (!FACES.includes(face)) refuse('Bid on a face from 2 to 6');
  const all = sum(s.dice.map((d) => d.length));
  if (!Number.isInteger(count) || count < 1) refuse('Bid at least one die');
  if (count > all) refuse(`There are only ${all} dice`);
  if (count < least(top(s), face)) refuse('Raise the count or the face');
  place(s, seat, count, face);
  rivals(s, random);
}

export function call(s: State, seat: Seat, random: Random) {
  check(s, seat);
  if (!s.bids.length) refuse('Open the round with a bid');
  reveal(s, seat);
  rivals(s, random);
}

export function next(s: State, seat: Seat, random: Random) {
  if (!s.shown) refuse('Finish this round first');
  if (s.ready[seat]) refuse("You're already ready");
  s.ready[seat] = true;
  if (!s.ready.every(Boolean)) return;
  const loser = s.shown.loser;
  s.turn = s.dice[loser].length ? loser : after(s, loser);
  s.round++;
  rollFor(
    s,
    s.dice.map((d) => d.length),
  );
  rivals(s, random);
}

export function see({ dice, deck: _, ...t }: State, seat: Seat | null): View {
  return { ...t, dice: seat === null ? [] : dice[seat], left: dice.map((d) => d.length) };
}

/** Ten for each die the rivals lost, and twenty for each die kept in a win. */
export const soloScore = (s: State) =>
  10 * sum(s.dice.slice(1).map((d) => s.start - d.length)) + 20 * s.dice[0].length;

export function outcome(s: State): Result | null {
  if (!s.over) return null;
  const winner = s.dice.findIndex((d) => d.length);
  if (!s.solo) return { winners: [winner] };
  const won = s.dice[0].length > 0;
  return {
    winners: won ? [0] : [],
    label: `${won ? 'Won' : 'Out'} with ${soloScore(s)} points`,
  };
}

/** The chance that at least `need` of `n` hidden dice count. */
export function odds(need: number, n: number): number {
  if (need <= 0) return 1;
  if (need > n) return 0;
  let p = (2 / 3) ** n;
  let below = p;
  for (let k = 1; k < need; k++) {
    p = (p * (n - k + 1)) / k / 2;
    below += p;
  }
  return Math.max(0, 1 - below);
}

/** A bid as [count, face], or null to call. */
export function choose(
  v: View,
  me: Seat,
  strength: Strength,
  random: Random,
): [number, number] | null {
  const all = sum(v.left);
  const hidden = all - v.dice.length;
  const now = top(v);
  const lean = whim(v.mood, me, v.round);
  // Whoever bid a face probably holds some of it.
  const trust = (face: number) => {
    if (strength !== 'hard') return 0;
    const who = new Set(v.bids.filter((b) => b.face === face && b.seat !== me).map((b) => b.seat));
    let t = 0;
    for (const w of who) t += Math.min(1.2, v.left[w] * 0.25);
    return t;
  };
  const chance = (count: number, face: number) => {
    const need = count - countOf(v.dice, face);
    const t = trust(face);
    const whole = Math.floor(t);
    const a = odds(need - whole, hidden);
    return a + (odds(need - whole - 1, hidden) - a) * (t - whole);
  };

  if (!now) {
    const face = bestOf(
      FACES,
      (f) => countOf(v.dice, f) + (lean > 0.85 ? random.next() * 3 : 0),
      random,
    )!;
    const guess = countOf(v.dice, face) + hidden / 3;
    const count = Math.round(guess * (0.55 + lean * 0.3));
    return [Math.max(1, Math.min(all, count)), face];
  }

  const options = FACES.map((f) => [least(now, f), f] as [number, number]).filter(
    ([c]) => c <= all,
  );
  if (!options.length) return null;
  const noise = strength === 'easy' ? 0.5 : strength === 'medium' ? 0.15 : 0.06;
  const best = bestOf(options, ([c, f]) => chance(c, f) + random.next() * noise)!;
  const holds = chance(now.count, now.face);
  const mine = chance(best[0], best[1]);
  // The next player may raise instead of calling, so a shaky bid is worth more than its odds.
  const nerve = 0.12 + lean * 0.12 + (strength === 'easy' ? (random.next() - 0.5) * 0.5 : 0);
  if (holds < 0.5 && 1 - holds > mine + nerve) return null;
  return best;
}
