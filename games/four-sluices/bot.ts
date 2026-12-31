// Computer players for Four Sluices. They see only their own seat's view.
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
import {
  downstream,
  JAMS,
  jamOf,
  ROUNDS,
  type Round,
  reaches,
  SLUICES,
  score,
  suspects,
  tableFor,
  type View,
  type Work,
  walks,
} from './rules';

export type Act = ['go', number] | ['work', Work] | ['speak', { stance: Stance }] | ['vote', Seat];

const LEVELS: Record<Strength, { noise: number; read: number; jitter: number; slip: number }> = {
  easy: { noise: 0.8, read: 0.5, jitter: 2, slip: 0.2 },
  medium: { noise: 0.35, read: 0.85, jitter: 0.8, slip: 0.08 },
  hard: { noise: 0.1, read: 1, jitter: 0.2, slip: 0 },
};

/** Boats an honest table gets through in a round. */
const PACE: Record<number, number> = { 4: 1.95, 5: 1.95, 6: 2.85 };

export interface Plan {
  value: number;
  to: number[];
}

/**
 * The best way for everyone to split their help. Ties go to helping at
 * home, in seat order, so that players who weigh sluices alike agree.
 */
export function plan(at: readonly number[], worth: readonly number[]): Plan {
  const n = at.length;
  let best = -Infinity;
  let pick = 0;
  let value = 0;
  const c = [0, 0, 0, 0];
  for (let m = 0; m < 1 << n; m++) {
    c[0] = c[1] = c[2] = c[3] = 0;
    let away = 0;
    for (let i = 0; i < n; i++) {
      if (m & (1 << i)) {
        c[(at[i] + 1) & 3]++;
        away++;
      } else c[at[i]]++;
    }
    let got = 0;
    for (let s = 0; s < 4; s++) if (c[s] >= 2) got += worth[s];
    const v = got - away * 0.001;
    if (v > best) {
      best = v;
      pick = m;
      value = got;
    }
  }
  return { value, to: at.map((a, i) => (pick & (1 << i) ? downstream(a) : a)) };
}

/** The chance that a boat waits at each sluice. */
function belief(r: Round, seats: number): number[] {
  const known = r.boats.filter((b) => b).length;
  const unknown = r.boats.filter((b) => b === null).length;
  const rest = unknown ? (tableFor(seats).boats - known) / unknown : 0;
  return r.boats.map((b) => (b === null ? rest : b ? 1 : 0));
}

/** How good it is to stand at `s`: within reach of a boat, and of a second if possible. */
function appeal(worth: readonly number[], s: number) {
  const a = worth[s];
  const b = worth[downstream(s)];
  return Math.max(a, b) + 0.5 * Math.min(a, b) + 0.05 * a;
}

/** How likely each seat is to be the Pirate. `open` leaves out what only this seat knows. */
export function suspicion(v: View, strength: Strength = 'medium', open = false) {
  const { read } = LEVELS[strength];
  const known = v.roles.map((r) => (open || r === null ? null : r === 'pirate'));
  const groups: GroupClue[] = [];
  const lean = Array<number>(v.seats).fill(0);
  for (const r of v.rounds) {
    if (!r.out.length) continue;
    if (jamOf(r) >= 0) {
      // Weaker players sometimes forget who was near a jam.
      const forget = strength === 'easy' && groups.length % 2 === 1;
      groups.push({ seats: suspects(r), weights: [forget ? -1 : -Infinity, 0] });
      continue;
    }
    // Whoever passed up a covered chance to stop a boat looks a little more honest.
    r.at.forEach((a, i) => {
      const chance = [a, downstream(a)].some(
        (s) => r.out[s] === 'open' && r.boats[s] && r.at.filter((b) => reaches(b, s)).length > 2,
      );
      if (chance) lean[i] -= 0.1 * read;
    });
  }
  const pairs: PairClue[] = [];
  v.said.forEach((st, i) => {
    if (st) {
      const w = (st.kind === 'suspect' ? 0.8 : -0.4) * read;
      pairs.push([i, st.target, 0, w, 0, -w]);
    }
  });
  return deduce({ known, count: 1, lean, pairs, groups });
}

const latest = (v: View) => v.rounds[v.rounds.length - 1];
const worthOf = (r: Round) => r.boats.map((b) => (b ? 1 : 0));

function place(v: View, me: Seat, strength: Strength, random: Random): number {
  const worth = belief(latest(v), v.seats);
  const { noise } = LEVELS[strength];
  return bestOf(walks(v.rounds, me), (s) => appeal(worth, s) + random.next() * noise, random)!;
}

function help(v: View, me: Seat, strength: Strength, random: Random): Work {
  const r = latest(v);
  const worth = worthOf(r);
  const a = r.at[me];
  const b = downstream(a);
  if (random.next() < LEVELS[strength].slip) return { to: worth[b] > worth[a] ? b : a };
  if (strength === 'hard') {
    // Between equal plans, take the one further from a likely Pirate.
    const odds = suspicion(v, strength).odds;
    for (const s of SLUICES) {
      let risk = 0;
      r.at.forEach((x, i) => {
        if (reaches(x, s)) risk += odds[i];
      });
      worth[s] *= 1 - 0.3 * risk;
    }
  }
  return { to: plan(r.at, worth).to[me] };
}

function sabotage(v: View, me: Seat, strength: Strength, random: Random): Work {
  const r = latest(v);
  const worth = worthOf(r);
  const honest = plan(r.at, worth);
  const { boats, jams } = score(v.rounds);
  const { goal } = tableFor(v.seats);
  const left = ROUNDS - v.rounds.length;
  const pace = PACE[v.seats] ?? 2;

  const others = seatOrder(v.seats).filter((i) => i !== me);
  const options = [r.at[me], downstream(r.at[me])].map((s) => {
    // The others are expected to keep to the honest plan.
    let after = 0;
    for (const x of SLUICES)
      if (x !== s && others.filter((i) => honest.to[i] === x).length >= 2) after += worth[x];
    const cover = others.filter((i) => reaches(r.at[i], s)).length;
    return { s, after, saved: honest.value - after, cover };
  });
  const o = bestOf(options, (x) => x.saved + Math.min(x.cover, 3), random)!;
  const jam = { to: o.s, jam: true };
  const pass = { to: honest.to[me] };
  if (o.saved <= 0 || boats + o.after >= goal) return pass;
  // A winning round must be stopped whatever it costs.
  if (boats + honest.value >= goal) return jam;
  if (!left) return pass;
  if (strength === 'easy') return random.next() < 0.5 ? jam : pass;
  if (!o.cover) return pass;

  // How many more boats the Keepers can afford to lose.
  const room = (left * pace - (goal - boats - honest.value)) / pace;
  const heat = suspicion(v, strength, true).odds[me] - 1 / v.seats;
  const care = strength === 'hard' ? 1 : 0.6;
  let p = 0.35 + 0.4 * room + care * (0.6 * (Math.min(o.cover, 3) - 2) - 2.5 * heat);
  p += 0.2 * (whim(v.lot, me) - 0.5);
  if (jams === JAMS - 1) p -= 0.6;
  return random.next() < p ? jam : pass;
}

export function choose(v: View, me: Seat, strength: Strength, random: Random): Act {
  const pirate = v.roles[me] === 'pirate';
  if (v.phase === 'go') return ['go', place(v, me, strength, random)];
  if (v.phase === 'work') return ['work', (pirate ? sabotage : help)(v, me, strength, random)];
  const pool = seatOrder(v.seats).filter((i) => i !== me);
  const odds = suspicion(v, strength, pirate).odds;
  const jitter = pirate ? 0.2 : LEVELS[strength].jitter;
  const target = bestOf(
    pool,
    (i) => odds[i] * 4 + whim(v.lot, me, i) * 0.3 + random.next() * jitter,
  )!;
  if (v.phase === 'talk') return ['speak', { stance: { kind: 'suspect', target } }];
  return ['vote', target];
}
