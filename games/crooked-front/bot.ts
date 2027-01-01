// Computer players for Crooked Front. They see only their own seat's view.
import {
  bestOf,
  deduce,
  type GroupClue,
  type PairClue,
  type Random,
  type Seat,
  type Stance,
  type Strength,
  seatOrder,
  whim,
} from 'zolvery';
import { isleOf, WILDS } from './island';
import {
  type Assault,
  FORTS,
  type Launch,
  repulsed,
  stormed,
  tableFor,
  taken,
  type View,
} from './rules';

export type Act =
  ['launch', Launch] | ['join', boolean] | ['speak', { stance: Stance }] | ['vote', Seat];

const LEVELS: Record<Strength, { noise: number; read: number; jitter: number }> = {
  easy: { noise: 0.6, read: 0.35, jitter: 2.2 },
  medium: { noise: 0.2, read: 0.85, jitter: 0.5 },
  hard: { noise: 0.05, read: 1, jitter: 0.15 },
};

/** How often a raider is assumed to betray an assault. */
const RATE = 0.45;
/** How much likelier a leader with a raider's knowledge is to pick a fort. */
const LURE = 1.4;

/** Fields an assault takes on average. */
const PACE = 0.75;

const inIt = (a: Assault, i: Seat) => a.seat === i || a.ally === i;

/** The chance that an unscouted, untouched field hides a fort. */
function density(v: View, forts: readonly (boolean | null)[]) {
  let hidden = FORTS;
  let unknown = 0;
  for (let c = 0; c < WILDS; c++) {
    if (forts[c]) hidden--;
    else if (forts[c] === null && !stormed(v.assaults, c)) unknown++;
  }
  return Math.max(0.05, Math.min(0.6, hidden / Math.max(1, unknown)));
}

/** What is surely known about a field: true for a fort, false for open ground. */
function sure(v: View, forts: readonly (boolean | null)[], c: number): boolean | null {
  if (stormed(v.assaults, c)) return false;
  return forts[c];
}

/**
 * The chance that `c` hides a fort, given what is known and how assaults
 * there went. `risk` is the chance that a given assault held a raider.
 */
function fortChance(
  v: View,
  forts: readonly (boolean | null)[],
  c: number,
  prior: number,
  risk: (a: Assault) => number,
) {
  const k = sure(v, forts, c);
  if (k !== null) return k ? 1 : 0;
  let open = 1 - prior;
  for (const a of v.assaults) if (a.cell === c) open *= risk(a) * RATE;
  return prior / (prior + open);
}

/** Evidence from the assaults. */
function clues(v: View, forts: readonly (boolean | null)[], read: number) {
  const prior = density(v, forts);
  const groups: GroupClue[] = [];
  const lean = Array<number>(v.seats).fill(0);
  const share = tableFor(v.seats).raiders / v.seats;
  const guess = (a: Assault) =>
    v.roles[a.seat] === 'warden' || v.roles[a.ally] === 'warden' ? share : share * 1.7;
  for (const a of v.assaults) {
    const seats = [a.seat, a.ally];
    const k = sure(v, forts, a.cell);
    if (a.won) {
      const w = Math.log(1 - RATE) * read;
      groups.push({ seats, weights: [0, w, w * 1.3] });
      continue;
    }
    if (k === true) {
      // Only a raider knowingly marches on a fort.
      if (!v.assaults.slice(0, v.assaults.indexOf(a)).some((b) => b.cell === a.cell))
        lean[a.seat] += 0.5 * read;
      continue;
    }
    // Weigh this failure against the other failures on the same field.
    const others = v.assaults.filter((b) => b !== a && b.cell === a.cell);
    let p = 0;
    if (k === null) {
      let open = 1 - prior;
      for (const b of others) open *= guess(b) * RATE;
      p = prior / (prior + open);
    }
    const clean = p + 0.01;
    const dirty = p * LURE + (1 - p) * RATE + 0.01;
    const w = Math.log(dirty / clean) * read;
    groups.push({ seats, weights: [0, w, w] });
  }
  return { groups, lean };
}

/** How likely each seat is to be a raider. `open` leaves out what only this seat knows. */
export function suspicion(v: View, strength: Strength = 'medium', open = false) {
  const read = LEVELS[strength].read;
  const forts = open ? v.forts.map(() => null) : v.forts;
  const seen = open ? { ...v, roles: v.roles.map(() => null) } : v;
  const known = seen.roles.map((r) => (r === null ? null : r === 'raider'));
  const { groups, lean } = clues(seen, forts, read);
  const pairs: PairClue[] = [];
  v.said.forEach((st, i) => {
    if (st) {
      const w = (st.kind === 'suspect' ? 0.8 : -0.4) * read;
      pairs.push([i, st.target, 0, w, 0, -w]);
    }
  });
  return deduce({ known, count: tableFor(v.seats).raiders, lean, pairs, groups });
}

/** The middle of the stretch the final vote decides. */
const middle = (v: View) => (tableFor(v.seats).foothold + tableFor(v.seats).conquest) / 2;

/** How much taking `c` is worth. */
function prize(v: View, c: number, chance: (c: number) => number) {
  const { near, cutOff } = isleOf(v.coast);
  const cut = cutOff(v.land, c);
  let x = 1 + cut.length;
  for (const j of near[c]) {
    if (v.land[j] || cut.includes(j)) continue;
    const free = near[j].filter((k) => !v.land[k] && k !== c).length;
    // Loosen a field that is nearly cut off, most of all a fort.
    if (free === 1) x += 0.15 + 0.2 * chance(j);
    else x += 0.04;
  }
  return x;
}

const seedOf = (v: View) => (v.assaults[0] ? v.assaults[0].seat * 31 + v.assaults[0].cell : v.turn);

function willBetray(v: View, me: Seat, c: number, other: Seat, random: Random) {
  if (v.forts[c] || v.roles[other] === 'raider') return false;
  const t = tableFor(v.seats);
  const left = t.turns - v.assaults.length;
  const got = taken(v.land);
  const gain = 1 + isleOf(v.coast).cutOff(v.land, c).length;
  const done = v.assaults.filter((a) => a.betrayed.includes(me)).length;
  const fails = v.assaults.filter((a) => !a.won && inIt(a, me)).length;
  const tried = v.assaults.some((a) => a.cell === c);
  // How far the wardens stand to overshoot the middle at an honest pace.
  const slack = got + left * PACE - middle(v);
  if (got + gain >= t.conquest) return true;
  if (left === 1) {
    // The last assault matters only across an edge of the vote.
    const edge = (n: number) => (n < t.foothold ? 0 : n < t.conquest ? 1 : 2);
    return edge(got) !== edge(got + gain);
  }
  let p = 0.5;
  p *= 0.75 + 0.5 * whim(seedOf(v), me, 3);
  p += 0.12 * Math.max(-3, Math.min(3, slack));
  p -= 0.12 * done + 0.05 * fails;
  if (gain > 1) p += 0.25;
  if (tried) p *= 0.2;
  return random.next() < p;
}

function launch(v: View, me: Seat, strength: Strength, random: Random): Launch {
  const t = tableFor(v.seats);
  const { noise } = LEVELS[strength];
  const opts = isleOf(v.coast).targets(v.land);
  const pool = seatOrder(v.seats).filter((i) => i !== me);
  const tried = repulsed(v.assaults);
  const joined = (i: Seat) => v.assaults.filter((a) => a.ally === i).length;

  if (v.roles[me] === 'warden') {
    const sus = suspicion(v, strength);
    const ally = bestOf(
      pool,
      (i) => -sus.odds[i] - 0.06 * joined(i) + random.next() * noise,
      random,
    )!;
    const prior = density(v, v.forts);
    const risk = (a: Assault) => sus.risk([a.seat, a.ally]);
    const chance = (c: number) => fortChance(v, v.forts, c, prior, risk);
    const left = t.turns - v.assaults.length;
    const cell = bestOf(
      opts,
      (c) => {
        let x = (1 - chance(c)) * prize(v, c, chance);
        // Retaking a field exposes whoever failed there before.
        if (tried[c] && v.forts[c] === false && left > 2) x += 0.15;
        return x + random.next() * noise * 0.5;
      },
      random,
    )!;
    return { cell, ally };
  }

  const wardens = pool.filter((i) => v.roles[i] !== 'raider');
  const ally = bestOf(wardens, (i) => -0.1 * joined(i) + random.next(), random)!;
  const chance = (c: number) => (v.forts[c] ? 1 : 0);
  const traps = opts.filter((c) => v.forts[c] && !tried[c]);
  const safe = opts.filter((c) => !v.forts[c]);
  const left = t.turns - v.assaults.length;
  const slack = taken(v.land) + left * PACE - middle(v);
  const fails = v.assaults.filter((a) => !a.won && a.seat === me).length;
  const trap = 0.35 + 0.06 * Math.max(-3, Math.min(3, slack)) - 0.15 * fails;
  if (!safe.length || (traps.length && random.next() < trap))
    return { cell: random.pick(traps.length ? traps : opts), ally };
  const cell = bestOf(
    safe,
    (c) => prize(v, c, chance) * 0.4 - (tried[c] ? 0.3 : 0) + random.next() * 0.5,
    random,
  )!;
  return willBetray(v, me, cell, ally, random) ? { cell, ally, betray: true } : { cell, ally };
}

export function choose(v: View, me: Seat, strength: Strength, random: Random): Act {
  if (v.phase === 'lead') return ['launch', launch(v, me, strength, random)];
  if (v.phase === 'join')
    return ['join', v.roles[me] === 'raider' && willBetray(v, me, v.target, v.turn, random)];
  let pool = seatOrder(v.seats).filter((i) => i !== me);
  const raider = v.roles[me] === 'raider';
  let score: (i: Seat) => number;
  if (raider) {
    pool = pool.filter((i) => v.roles[i] !== 'raider');
    const odds = suspicion(v, strength, true).odds;
    // Raiders agree on one scapegoat without a word.
    score = (i) => odds[i] * 4 + whim(seedOf(v), i, 7) * 0.6;
  } else {
    const odds = suspicion(v, strength).odds;
    score = (i) => odds[i] * 4 + whim(seedOf(v), me, i) * 0.3;
  }
  const jitter = raider ? 0.2 : LEVELS[strength].jitter;
  const target = bestOf(pool, (i) => score(i) + random.next() * jitter, random)!;
  if (v.phase === 'talk') return ['speak', { stance: { kind: 'suspect', target } }];
  return ['vote', target];
}
