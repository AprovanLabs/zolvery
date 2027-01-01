// Computer players for Raft Astray. They see only their own seat's view.
import {
  bestOf,
  deduce,
  type PairClue,
  type Random,
  type Seat,
  type Strength,
  whim,
} from 'zolvery';
import {
  CURRENTS,
  type Current,
  chances,
  deckOf,
  type Leg,
  other,
  pilots,
  type River,
  sideOf,
  swing,
  tableFor,
  type View,
} from './rules';

export type Act =
  ['pick', Seat] | ['discard', number] | ['steer', number] | ['speak', { card?: Current }];

const LEVELS: Record<Strength, { noise: number; read: number; sly: number }> = {
  easy: { noise: 0.5, read: 0.4, sly: 0.5 },
  medium: { noise: 0.15, read: 0.9, sly: 0.85 },
  hard: { noise: 0.04, read: 1.1, sly: 1 },
};

/** How often a smuggler is assumed to steer for the cove. */
const RATE = 0.65;

/** What each card is worth to the rafters at a fork. */
function worth(r: River, odds: readonly number[], at: number): Record<Current, number> {
  const d = r.forks[at].down;
  const of = (c: Current) => odds[d[sideOf(r, at, c)]];
  return { left: of('left'), right: of('right'), drift: of('drift') };
}

/** Every way three cards can be drawn, with its chance. */
function draws(): { cards: Current[]; p: number }[] {
  const deck = deckOf();
  const n = deck.length;
  const count = CURRENTS.map((c) => deck.filter((d) => d === c).length);
  const out: { cards: Current[]; p: number }[] = [];
  for (let a = 0; a < 3; a++)
    for (let b = a; b < 3; b++)
      for (let c = b; c < 3; c++) {
        const left = count.slice();
        let p = 1;
        [a, b, c].forEach((k, i) => {
          p *= left[k]-- / (n - i);
        });
        const orders = a === c ? 1 : a === b || b === c ? 3 : 6;
        if (p > 0) out.push({ cards: [CURRENTS[a], CURRENTS[b], CURRENTS[c]], p: p * orders });
      }
  return out;
}

const same = (a: readonly Current[], b: readonly Current[]) =>
  a.length === b.length && a.every((c, i) => c === b[i]);

/** The pair a captain passes: dropping the worst for rafters, or the best. */
function pass(cards: readonly Current[], w: Record<Current, number>, harm: boolean): Current[] {
  let drop = 0;
  for (let i = 1; i < cards.length; i++)
    if (harm ? w[cards[i]] > w[cards[drop]] : w[cards[i]] < w[cards[drop]]) drop = i;
  return cards.filter((_, i) => i !== drop);
}

const play = (pair: readonly Current[], w: Record<Current, number>, harm: boolean) =>
  (harm ? w[pair[1]] < w[pair[0]] : w[pair[1]] > w[pair[0]]) ? pair[1] : pair[0];

/** How likely this leg looks in each case of who is a smuggler. */
function weigh(
  leg: Leg,
  w: Record<Current, number>,
  all: { cards: Current[]; p: number }[],
  read: number,
): PairClue {
  const gap = Math.max(w.left, w.right) - Math.min(w.left, w.right);
  const good = (c: Current) => w[c] > Math.min(w.left, w.right);
  const like = [0, 0, 0, 0];
  // Cases: neither, only the pilot, only the captain, both.
  const ways = (bad: boolean): [boolean, number][] =>
    bad
      ? [
          [true, RATE],
          [false, 1 - RATE],
        ]
      : [[false, 1]];
  for (const d of all) {
    if (leg.drawn && !same(d.cards, leg.drawn)) continue;
    for (let k = 0; k < 4; k++)
      for (const [hc, pc] of ways(k >= 2)) {
        const pair = pass(d.cards, w, hc);
        if (leg.passed && !same(pair, leg.passed)) continue;
        for (const [hp, pp] of ways(k % 2 === 1)) {
          const c = play(pair, w, hp);
          if (good(c) !== good(leg.card)) continue;
          const rest = pair[0] === c ? pair[1] : pair[0];
          let p = d.p * pc * pp;
          // Rafters tell the truth. Smugglers say what suits them.
          if (leg.pilotSaid && k % 2 === 0 && good(leg.pilotSaid) !== good(rest)) p *= 0.03;
          if (leg.captainSaid && k < 2 && good(leg.captainSaid) !== good(rest)) p *= 0.03;
          like[k] += p;
        }
      }
  }
  const scale = read * Math.min(1.2, 0.25 + gap * 3);
  const log = (x: number) => Math.max(-4, Math.log(x + 0.01)) * scale;
  return [leg.captain, leg.pilot, log(like[0]), log(like[1]), log(like[2]), log(like[3])];
}

/** How likely each seat is to be a smuggler. */
export function suspicion(v: View, strength: Strength = 'medium') {
  const read = LEVELS[strength].read;
  const odds = chances(v.river);
  const all = draws();
  const known = v.roles.map((r) => (r === null ? null : r === 'smuggler'));
  const pairs = v.legs.map((l) => weigh(l, worth(v.river, odds, l.from), all, read));
  return deduce({ known, count: tableFor(v.seats).smugglers, pairs });
}

const seedOf = (v: View) => v.river.forks[0].x * 131 + v.river.forks.length + v.river.home;

/** Whether a smuggler steers for the cove at this fork. */
function harms(v: View, me: Seat, odds: number[], strength: Strength, random: Random) {
  const r = v.river;
  const d = r.forks[v.at].down;
  const lo = Math.min(odds[d[0]], odds[d[1]]);
  const hi = Math.max(odds[d[0]], odds[d[1]]);
  if (lo === 0 || hi === 1) return true;
  const left = r.length - r.forks[v.at].row;
  let p = 0.55;
  p += (whim(seedOf(v), me, 5) - 0.5) * 0.3;
  // Late forks and a raft near home call for action.
  p += Math.max(0, 5 - left) * 0.1;
  p += (odds[v.at] - 0.6) * 0.8;
  const done = v.legs.filter(
    (l) =>
      (l.captain === me || l.pilot === me) && swing(r, odds, l.from, sideOf(r, l.from, l.card)) < 0,
  ).length;
  p -= done * 0.08 * LEVELS[strength].sly;
  return random.next() < p;
}

function choosePilot(v: View, me: Seat, odds: number[], strength: Strength, random: Random) {
  const pool = pilots(v);
  const { noise } = LEVELS[strength];
  const used = (i: Seat) => v.legs.filter((l) => l.pilot === i).length;
  if (v.roles[me] === 'rafter') {
    const sus = suspicion(v, strength).odds;
    return bestOf(pool, (i) => -sus[i] - 0.04 * used(i) + random.next() * noise, random)!;
  }
  const mate = pool.find((i) => v.roles[i] === 'smuggler');
  const r = v.river;
  const d = r.forks[v.at].down;
  const decisive = odds[d[0]] === 0 || odds[d[1]] === 0 || r.length - r.forks[v.at].row <= 2;
  if (mate !== undefined && (decisive || random.next() < 0.35)) return mate;
  const honest = pool.filter((i) => i !== mate);
  return bestOf(
    honest.length ? honest : pool,
    (i) => -0.1 * used(i) + random.next() * 0.3,
    random,
  )!;
}

/** What to say the other card was, after a turn toward the cove. */
function claim(v: View, me: Seat, odds: number[], random: Random): Current | undefined {
  const leg = v.legs[v.legs.length - 1];
  const truth = other(leg)!;
  const w = worth(v.river, odds, leg.from);
  const worst: Current = w.left > w.right ? 'right' : 'left';
  const pilot = me === leg.pilot;
  const partner = pilot ? leg.captain : leg.pilot;
  const caught = w[truth] > w[leg.card];

  if (v.roles[me] === 'rafter') {
    if (!pilot && leg.pilotSaid && w[leg.pilotSaid] !== w[truth]) return truth;
    return !caught && random.next() < 0.15 ? undefined : truth;
  }
  if (!pilot && v.roles[partner] === 'smuggler') return leg.pilotSaid ?? undefined;
  if (!caught) return truth;
  // Caught holding the better card.
  if (pilot) return worst;
  return leg.pilotSaid && w[leg.pilotSaid] <= w[leg.card] ? leg.pilotSaid : worst;
}

export function choose(v: View, me: Seat, strength: Strength, random: Random): Act {
  const odds = chances(v.river);
  const bad = v.roles[me] === 'smuggler';
  if (v.phase === 'pick') return ['pick', choosePilot(v, me, odds, strength, random)];
  if (v.phase === 'talk') {
    const card = claim(v, me, odds, random);
    return ['speak', card ? { card } : {}];
  }
  const w = worth(v.river, odds, v.at);
  const allied = bad && v.roles[v.phase === 'discard' ? v.pilot : v.captain] === 'smuggler';
  const harm = bad && (allied || harms(v, me, odds, strength, random));
  const idx = v.hand.map((_, i) => i);
  const slip = strength === 'easy' && !bad && random.next() < 0.08;
  const sign = harm || slip ? -1 : 1;
  if (v.phase === 'discard') return ['discard', bestOf(idx, (i) => -sign * w[v.hand[i]], random)!];
  return ['steer', bestOf(idx, (i) => sign * w[v.hand[i]], random)!];
}
