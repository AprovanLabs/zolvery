import {
  closeRound,
  penalize,
  type Random,
  type RoundTally,
  refuse,
  rollDice,
  type Seat,
  type Strength,
  seatAfter,
  startRounds,
  whim,
} from 'zolvery';

/** Every roll from weakest to strongest. */
export const ORDER = [
  31, 32, 41, 42, 43, 51, 52, 53, 54, 61, 62, 63, 64, 65, 11, 22, 33, 44, 55, 66, 21,
];
export const MEYER = 21;
export const rankOf = (v: number) => ORDER.indexOf(v);
export const rollOf = (d: readonly number[]) => Math.max(d[0], d[1]) * 10 + Math.min(d[0], d[1]);
export const isPair = (v: number) => v % 11 === 0;
export const nameOf = (v: number) => (v === MEYER ? 'Meyer' : String(v));
/** Rolls above `v`, weakest first. */
export const above = (v: number | null) => ORDER.slice(v === null ? 0 : rankOf(v) + 1);

export interface Claim {
  seat: Seat;
  value: number;
  /** Passed on without looking. */
  blind: boolean;
}

export interface Ended {
  claim: Claim;
  caller: Seat;
  dice: number[];
  lied: boolean;
  loser: Seat;
}

export interface State {
  tally: RoundTally;
  dice: number[];
  /** Who rolled the dice under the cup. */
  roller: Seat | null;
  claim: Claim | null;
  /** The claim before the current one. */
  before: number | null;
  /** Whether the seat to move has taken the cup and must claim. */
  holding: boolean;
  blind: boolean;
  throws: number;
  /** Claims made this round. */
  claims: number;
  /** How each round ended. */
  past: Ended[];
}

export const usualRounds = (seats: number) => Math.min(12, 4 + seats * 2);

export function start(seats: number, lives: number): State {
  return {
    tally: startRounds(seats, { rounds: usualRounds(seats), scoring: 'lives', start: lives }),
    dice: [],
    roller: null,
    claim: null,
    before: null,
    holding: false,
    blind: false,
    throws: 0,
    claims: 0,
    past: [],
  };
}

/** Only the player who rolled knows the dice. */
export const see = (s: State, seat: Seat | null): State =>
  seat !== null && seat === s.roller ? s : { ...s, dice: [] };

function take(s: State) {
  if (s.holding) refuse('Make a claim');
  if (s.claim?.value === MEYER) refuse('Nothing beats Meyer. Lift the cup');
}

export function roll(s: State, random: Random) {
  take(s);
  s.dice = rollDice(random, 2).sort((a, b) => b - a);
  s.roller = s.tally.turn;
  s.holding = true;
  s.blind = false;
  s.throws++;
}

export function pass(s: State) {
  take(s);
  if (!s.claim) refuse('Roll first');
  s.holding = true;
  s.blind = true;
}

export function claim(s: State, value: unknown) {
  if (!s.holding) refuse('Take the cup first');
  if (typeof value !== 'number' || rankOf(value) < 0) refuse('That is no roll');
  if (s.claim && rankOf(value) <= rankOf(s.claim.value))
    refuse(`Claim more than ${nameOf(s.claim.value)}`);
  s.before = s.claim?.value ?? null;
  s.claim = { seat: s.tally.turn, value, blind: s.blind };
  s.claims++;
  s.holding = false;
  s.blind = false;
  s.tally.turn = seatAfter(s.tally);
}

export function lift(s: State) {
  if (s.holding || !s.claim) refuse('There is no claim to check');
  const caller = s.tally.turn;
  const lied = rankOf(rollOf(s.dice)) < rankOf(s.claim.value);
  const loser = lied ? s.claim.seat : caller;
  penalize(s.tally, loser);
  s.past.push({ claim: s.claim, caller, dice: s.dice, lied, loser });
  closeRound(s.tally, loser);
  s.dice = [];
  s.roller = null;
  s.claim = null;
  s.before = null;
  s.claims = 0;
}

// Bots

const ways = (v: number) => (isPair(v) ? 1 : 2);
/** The chance that a fresh roll is at least `v`. */
export function chance(v: number) {
  let n = 0;
  for (let i = rankOf(v); i < ORDER.length; i++) n += ways(ORDER[i]);
  return n / 36;
}

export type Play = ['roll'] | ['pass'] | ['lift'] | ['claim', number];

/** How each strength plays. `group` is the extra patience at a table of three or more. */
const STYLE = {
  easy: { doubt: 0.45, pressure: 0, nerve: 0.6, limit: 0.5, hide: 0, jump: 1, far: 5, group: 0 },
  medium: {
    doubt: 0.5,
    pressure: 0.15,
    nerve: 0.35,
    limit: 0.45,
    hide: 0.25,
    jump: 0.6,
    far: 4,
    group: 0.05,
  },
  hard: {
    doubt: 0.53,
    pressure: 0.19,
    nerve: 0.12,
    limit: 0.4,
    hide: 0.15,
    jump: 0.44,
    far: 4,
    group: 0.1,
  },
};

function shouldLift(v: State, me: Seat, strength: Strength) {
  const c = v.claim!;
  if (c.value === MEYER) return true;
  if (v.roller === me && v.dice.length) return rankOf(rollOf(v.dice)) < rankOf(c.value);
  const k = STYLE[strength];
  const from = v.before === null ? 1 : chance(v.before);
  // A rare claim is doubtful, and so is one made under pressure.
  const doubt = (1 - chance(c.value)) * k.doubt + (1 - from) * k.pressure + (c.blind ? 0.05 : 0);
  return (
    doubt + (whim(me, v.tally.round, v.claims, c.value) - 0.5) * k.nerve >
    k.limit + (v.tally.scores.length > 2 ? k.group : 0)
  );
}

export function choose(v: State, me: Seat, strength: Strength, random: Random): Play {
  const c = v.claim;
  const seats = v.tally.scores.length;
  const k = STYLE[strength];
  const known = v.roller === me && v.dice.length ? rollOf(v.dice) : null;
  if (!v.holding) {
    if (!c) return ['roll'];
    if (shouldLift(v, me, strength)) return ['lift'];
    const next = above(c.value)[0];
    if (known !== null) return rankOf(known) >= rankOf(next) ? ['pass'] : ['roll'];
    const urge = whim(me, v.throws, v.claims);
    if (seats > 2 && strength !== 'easy' && !c.blind && chance(next) < 0.45 && urge < 0.1)
      return ['pass'];
    return ['roll'];
  }
  const open = above(c?.value ?? null);
  const pick = (i: number): Play => ['claim', open[Math.max(0, Math.min(open.length - 1, i))]];
  if (known !== null && rankOf(known) >= rankOf(open[0])) {
    const at = open.indexOf(known);
    // Hide a strong roll now and then.
    return pick(random.next() < k.hide ? at - random.int(1, 3) : at);
  }
  if (!c) return pick(random.int(2, 8));
  return pick(random.next() < k.jump ? random.int(1, k.far) : 0);
}
