// Bots judge who likely argued against their own reports, since only so many
// players are led astray each crossing, and weigh each argument by trust.
import { deduce, type Random, type Strength, whim } from 'zolvery';
import {
  current,
  favors,
  GOALS,
  lean,
  type Report,
  type Round,
  SHAPES,
  score,
  sumOf,
  tableFor,
  type View,
} from './rules';

export type BotMove = ['show', number] | ['vote', number];

interface Level {
  /** How much past crossings sway trust. */
  read: number;
  /** How much randomness sways votes. */
  noise: number;
}
const LEVELS: Record<Strength, Level> = {
  easy: { read: 0.3, noise: 2 },
  medium: { read: 0.65, noise: 1.1 },
  hard: { read: 0.9, noise: 0.6 },
};

/** Worth of one's own lead, and of a report someone else showed, by size. */
const OWN = [0, 0.3, 0.6, 1.0, 1.4];
const SAID = [0, 0.2, 0.45, 0.8];
/** How far a suspected wrecker's report counts against its route. */
const DOUBT = 0.5;
/** How readily a wrecker argues for the worse route. */
const PUSH = 0.7;
/** How often the stronger of two reports for one route is shown. */
const STRONGER = 0.6;

/** The chance of showing `v` among the reports held for one route. */
function shows(held: number[], v: number) {
  if (!held.length) return 0;
  if (held.length === 1 || held[0] === held[1]) return held[0] === v ? 1 : 0;
  return held[0] === v ? STRONGER : held[1] === v ? 1 - STRONGER : 0;
}

/**
 * How likely a driver and a wrecker are to show `s` from a hand that favors
 * the safe route (`right`) or the other. `along` says `s` backs that hand.
 */
function likelihood(s: Report, along: boolean, right: boolean) {
  let d = 0;
  let w = 0;
  let open = 0;
  for (const sh of SHAPES) if (sh.lose.length) open += sh.share;
  for (const sh of SHAPES) {
    const q = shows(along ? sh.win : sh.lose, s.value) * sh.share;
    if (!q) continue;
    const honest = q * (along ? 0.97 : 0.03);
    d += honest;
    // A wrecker whose reports favor the safe route always holds one against it.
    if (right) w += sh.lose.length ? (q / open) * (along ? 1 - PUSH : PUSH) : 0;
    else w += honest;
  }
  return [d, w];
}

/** The number of ways to choose `c` of `n` players. */
function ways(n: number, c: number) {
  let w = 1;
  for (let i = 1; i <= c; i++) w = (w * (n - c + i)) / i;
  return w;
}

/**
 * What one finished crossing says about each player, as log odds of being a
 * wrecker.
 */
export function clues(r: Round): number[] {
  const n = r.shown.length;
  const t = tableFor(n);
  const share = t.wreckers / n;
  const like = r.shown.map((s) => {
    const along = s.on === r.safe;
    return [likelihood(s, along, true), likelihood(s, !along, false)];
  });
  const mix = (i: number, k: number) => (1 - share) * like[i][k][0] + share * like[i][k][1];
  // dist[c]: chance of what was seen if c of the other players were led astray.
  const fixed = (i: number) => {
    const h = r.hands[i];
    return h ? (favors(sumOf(h)) === r.safe ? 0 : 1) : -1;
  };
  const step = (dist: number[], i: number) => {
    const f = fixed(i);
    const next = new Array<number>(n + 1).fill(0);
    for (let c = 0; c < n; c++) {
      if (!dist[c]) continue;
      if (f !== 1) next[c] += dist[c] * (f === 0 ? 1 : mix(i, 0));
      if (f !== 0) next[c + 1] += dist[c] * (f === 1 ? 1 : mix(i, 1));
    }
    return next;
  };
  const start = new Array<number>(n + 1).fill(0);
  start[0] = 1;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    if (fixed(i) >= 0) {
      out.push(0);
      continue;
    }
    let dist = start;
    for (let j = 0; j < n; j++) if (j !== i) dist = step(dist, j);
    let d = 0;
    let w = 0;
    for (const c of t.astray)
      for (const k of [0, 1]) {
        // Each set of c players is equally likely to be led astray.
        const p = c - k >= 0 ? dist[c - k] / ways(n, c) : 0;
        d += p * like[i][k][0];
        w += p * like[i][k][1];
      }
    out.push(d > 0 && w > 0 ? Math.max(-2, Math.min(2.5, Math.log(w / d))) : 0);
  }
  return out;
}

/** The chance that each player is a wrecker, from what `me` has seen. */
export function odds(v: View, me: number, strength: Strength = 'medium') {
  const n = v.roles.length;
  const { read } = LEVELS[strength];
  const tilt = new Array<number>(n).fill(0);
  for (const r of v.rounds) {
    if (r.taken === null) continue;
    const good = r.safe!;
    const c = clues(r);
    for (let i = 0; i < n; i++) {
      if (i === me) continue;
      const argued = r.shown[i].on === good;
      const voted = r.votes[i] === good;
      // Votes echo the table, so they count for less than arguments.
      const e = voted ? (argued ? -0.1 : -0.3) : argued ? 0.6 : 0.2;
      tilt[i] += (c[i] + e) * read;
    }
  }
  return deduce({
    known: v.roles.map((r) => (r === null ? null : r === 'wrecker')),
    count: tableFor(n).wreckers,
    lean: tilt,
  }).odds;
}

const worth = (s: Report, p: number) => (1 - p) * SAID[s.value] - p * DOUBT;

/** How far the evidence leans toward route 0 for a driver. */
export function belief(v: View, me: number, p: number[]) {
  const r = current(v);
  const m = lean(sumOf(r.hands[me]!));
  let b = Math.sign(m) * OWN[Math.abs(m)];
  r.shown.forEach((s, i) => {
    if (i !== me) b += s.on === 0 ? worth(s, p[i]) : -worth(s, p[i]);
  });
  return b;
}

function reportFor(hand: Report[], route: number, random: Random) {
  const ks = hand.flatMap((s, k) => (s.on === route ? [k] : []));
  return ks.length > 1 && random.next() > STRONGER ? ks[1] : ks[0];
}

/** How readily a wrecker pushes for the worse route now. */
function urge(v: View, me: number, strength: Strength) {
  const { good, bad } = score(v.rounds);
  if (good === GOALS.driver - 1) return 1;
  if (strength === 'easy') return 0.9;
  // One wreck from winning, a wrecker can afford to wait and regain trust.
  let u = PUSH + 0.15 * (good - bad) - (bad === GOALS.wrecker - 1 ? 0.3 : 0);
  // Two wreckers take turns leading the table astray.
  const mates = v.roles.flatMap((r, i) => (r === 'wrecker' ? [i] : []));
  if (mates.length > 1) u += mates[(v.lot + v.rounds.length) % 2] === me ? 0.2 : -0.35;
  return Math.max(0, Math.min(1, u));
}

function argue(v: View, me: number, strength: Strength, random: Random) {
  const r = current(v);
  const hand = r.hands[me]!;
  let route = favors(sumOf(hand));
  if (v.roles[me] === 'wrecker') {
    const bad = 1 - r.safe!;
    if (route !== bad && whim(v.lot, me, v.rounds.length) < urge(v, me, strength)) route = bad;
  }
  return reportFor(hand, route, random);
}

function ballot(v: View, me: number, strength: Strength, random: Random) {
  const r = current(v);
  const n = v.roles.length;
  const mine = r.shown[me].on;
  if (v.roles[me] !== 'wrecker') {
    const b = belief(v, me, odds(v, me, strength)) + (random.next() - 0.5) * LEVELS[strength].noise;
    return b > 0 ? 0 : b < 0 ? 1 : mine;
  }
  const good = r.safe!;
  const bad = 1 - good;
  if (strength === 'easy') return random.next() < 0.8 ? bad : mine;
  const { good: g, bad: l } = score(v.rounds);

  // Guess how many votes the worse route would get with every wrecker's.
  const q = tableFor(n).wreckers / n;
  let table = 0;
  for (const s of r.shown) table += s.on === good ? worth(s, q) : -worth(s, q);
  let against = 0;
  for (let i = 0; i < n; i++) {
    if (v.roles[i] === 'wrecker') {
      against++;
      continue;
    }
    const s = r.shown[i];
    const own = 0.9 - worth(s, q);
    against += 1 / (1 + Math.exp(1.5 * (table + (s.on === good ? own : -own))));
  }
  const edge = n % 2 === 0 ? (v.roles[r.leader] === 'wrecker' ? 0.5 : -0.5) : 0;
  const ahead = against + edge - n / 2;

  if (mine === bad) return ahead < -1.3 && g < GOALS.driver - 1 ? good : bad;
  if (g === GOALS.driver - 1 || l === GOALS.wrecker - 1) return ahead > -1 ? bad : good;
  // Having argued for the better route, switch only when it may decide things.
  return Math.abs(ahead) < 0.9 && whim(v.lot, me, v.rounds.length, 9) < urge(v, me, strength)
    ? bad
    : good;
}

export function choose(v: View, me: number, strength: Strength, random: Random): BotMove {
  return v.phase === 'argue'
    ? ['show', argue(v, me, strength, random)]
    : ['vote', ballot(v, me, strength, random)];
}
