import { bestOf, type Random, type Strength, sample, whim } from 'zolvery';
import {
  advance,
  copyField,
  EACH,
  type Field,
  g,
  HILL,
  HOLD,
  HOMES,
  holders,
  isLate,
  near,
  nextStep,
  type Order,
  onFlag,
  REACH,
  ROUNDS,
  SIZE,
  sees,
  steps,
  type View,
  verdict,
} from './rules';

interface Guess {
  f: Field;
  /** The other side's orders for the rounds ahead. */
  plan: Order[];
}

const aim = (f: Field, p: number) =>
  f.late[p] >= 0 ? f.late[p] : f.goal[p] >= 0 ? f.goal[p] : f.at[p];
const backOf = (side: number) => (side === 0 ? SIZE : -SIZE);

/** Guesses where the hidden enemies are and where they are going. */
function guess(v: View, fog: boolean[], random: Random): Field {
  const { flags } = v;
  const foe = 1 - v.me;
  const at = v.at.slice();
  const goal = v.goal.slice();
  const late = v.late.slice();
  const base = foe * EACH;
  const claimed = [false, false, false];
  for (let p = base; p < base + EACH; p++) {
    const j = flags.indexOf(at[p]);
    if (j >= 0) claimed[j] = true;
  }
  const claim = (from: number, noise: number) => {
    let best = 0;
    let top = Infinity;
    for (let j = 0; j < 3; j++) {
      const s = steps(from, flags[j]) + (claimed[j] ? 4 : 0) + random.next() * noise;
      if (s < top) {
        top = s;
        best = j;
      }
    }
    claimed[best] = true;
    return flags[best];
  };
  for (let k = 1; k <= EACH; k++) {
    const boss = k === EACH;
    const p = base + (boss ? 0 : k);
    goal[p] = late[p] = -1;
    if (at[p] >= 0) {
      if (!onFlag(flags, at[p]) && !boss && random.next() < 0.75) goal[p] = claim(at[p], 1.5);
      continue;
    }
    const known = v.seen[p] >= 0;
    const lost = v.when[p] >= 0 && !known;
    const from = known
      ? v.seen[p]
      : lost
        ? (foe === 0 ? SIZE - 1 : 0) * SIZE + (HOMES[p] % SIZE)
        : HOMES[p];
    const age = v.when[p] >= 0 ? v.round - v.when[p] : v.round;
    const dest = boss ? flags[random.int(0, 2)] + backOf(foe) : claim(from, 2.5);
    const walk = known || lost ? random.int(0, age) : Math.max(0, age - random.int(0, 2));
    let i = from;
    for (let t = 0; t < walk && i !== dest; t++) {
      const j = nextStep(i, dest);
      if (!fog[j]) break;
      i = j;
    }
    if (at.includes(i) || !fog[i]) {
      let spot = i;
      let top = Infinity;
      for (let c = 0; c < g.size; c++) {
        if (!fog[c]) continue;
        const d = steps(c, i);
        if (d >= top || at.includes(c)) continue;
        const s = d + random.next();
        if (s < top) {
          top = s;
          spot = c;
        }
      }
      i = spot;
    }
    at[p] = i;
    if (i !== dest && (!boss || random.next() < 0.4)) goal[p] = dest;
  }
  return { flags, at, goal, late, streak: v.streak.slice(), round: v.round };
}

/** A quick, sensible order for either side. */
function reflex(f: Field, side: number, random?: Random): Order {
  const base = side * EACH;
  const aims = [aim(f, base), aim(f, base + 1), aim(f, base + 2), aim(f, base + 3)];
  let best = HOLD;
  let top = -Infinity;
  for (let k = 0; k < EACH; k++) {
    const p = base + k;
    if (onFlag(f.flags, aims[k])) continue;
    const cost = (isLate(f.at, p) ? 1 : 0) + (k ? 0 : 1.5);
    for (let j = 0; j < 3; j++) {
      let to = f.flags[j];
      let extra = 0;
      if (aims.includes(to)) {
        to += backOf(side);
        if (aims.includes(to)) continue;
        extra = 3;
      }
      const s = -steps(f.at[p], to) - cost - extra + (random ? random.next() * 2.5 : 0);
      if (s > top) {
        top = s;
        best = { piece: k, to };
      }
    }
  }
  return best;
}

/** How good the field looks for `me`. */
function worth(f: Field, me: number, map: readonly number[], lean: readonly number[]): number {
  const v = verdict(f);
  if (v >= 0) return v === 2 ? 0 : v === me ? 300 - f.round * 4 : -300 + f.round * 4;
  const held = holders(f.flags, f.at);
  const left = ROUNDS - f.round;
  const at = f.at;
  let score = (f.streak[me] - f.streak[1 - me]) * 25;
  for (let side = 0; side < 2; side++) {
    const base = side * EACH;
    let s = 0;
    for (let j = 0; j < 3; j++) {
      const flag = f.flags[j];
      let close = 9;
      let guard = 0;
      for (let p = base; p < base + EACH; p++) {
        const i = at[p];
        const d = steps(i, flag);
        if (d === 1) guard++;
        // A piece busy on another flag won't come.
        else if (d > 0 && onFlag(f.flags, i)) continue;
        // A piece on its way there is nearer than it stands.
        const e = d > 0 && aim(f, p) === flag ? Math.max(1, d - 2) : d;
        if (e < close) close = e;
      }
      if (guard > 2) guard = 2;
      const w = side === me ? lean[j] : 1;
      if (held[j] === side) s += (50 + guard * 10) * w;
      else if (close <= left) s += Math.max(0, 24 - close * 5) * w + guard * 3;
    }
    const boss = at[base];
    for (let p = base; p < base + EACH; p++) {
      const i = at[p];
      if (map[i] === HILL) s += 2;
      if (p > base && left > 2 && steps(i, boss) <= REACH) s += 3;
      s -= Math.abs(((i / SIZE) | 0) - 3) * 1.5;
    }
    score += side === me ? s : -s;
  }
  return score;
}

/** A rough value for where a plan leaves `me`'s pieces, without playing it out. */
function sketch(f: Field, me: number, o: Order): number {
  const base = me * EACH;
  const ends = [0, 0, 0, 0];
  const lag = [0, 0, 0, 0];
  for (let k = 0; k < EACH; k++) {
    const p = base + k;
    ends[k] = k === o.piece ? o.to : aim(f, p);
    lag[k] = steps(f.at[p], ends[k]) + (k === o.piece && isLate(f.at, p) ? 1 : 0);
  }
  let s = 0;
  for (let j = 0; j < 3; j++) {
    const flag = f.flags[j];
    let close = 9;
    for (let k = 0; k < EACH; k++) {
      const d = steps(ends[k], flag);
      if (d === 1) s += 6;
      if (d === 0) close = Math.min(close, lag[k] * 0.5);
      else if (!onFlag(f.flags, ends[k])) close = Math.min(close, d + 1);
    }
    s -= close * 5;
  }
  for (let k = 1; k < EACH; k++) if (steps(ends[k], ends[0]) <= REACH) s += 3;
  return s;
}

function options(v: View, f: Field): Order[] {
  const base = v.me * EACH;
  const back = backOf(v.me);
  const out: Order[] = [];
  const aims = [0, 1, 2, 3].map((k) => aim(f, base + k));
  for (let k = 0; k < EACH; k++) {
    const here = f.at[base + k];
    const list: number[] = [];
    const add = (c: number) => {
      if (c >= 0 && c < g.size && !aims.includes(c) && !list.includes(c)) list.push(c);
    };
    if (aims[k] !== here) list.push(here);
    for (const flag of v.flags) {
      add(flag);
      for (const c of near(flag)) if (c !== flag - back || steps(here, c) <= 2) add(c);
    }
    for (const c of near(here)) add(c);
    if (k === 0) add(here - 2 * back);
    for (let c = 0; c < g.size; c++) if (v.map[c] === HILL && steps(c, here) <= 3) add(c);
    for (const to of list) out.push({ piece: k, to });
  }
  return out;
}

function play(f: Field, me: number, mine: Order | null, theirs: Order | null) {
  advance(f, me === 0 ? [mine, theirs] : [theirs, mine]);
}

const LEVELS = {
  easy: { pool: 16, keep: 0, worlds: 0, depth: 2, noise: 45 },
  medium: { pool: 24, keep: 8, worlds: 3, depth: 3, noise: 60 },
  hard: { pool: 28, keep: 10, worlds: 5, depth: 3, noise: 2 },
};

export function choose(v: View, strength: Strength, random: Random): Order {
  const me = v.me;
  const lv = LEVELS[strength] ?? LEVELS.medium;
  const lean = v.flags.map((_, j) => 0.9 + whim(v.whim, j) * 0.25);
  const fog = g.cells.map((c) => !onFlag(v.flags, c) && !sees(v.map, v.at, me, c));
  const world = (r: Random): Guess => {
    const f = guess(v, fog, r);
    const ahead = copyField(f);
    const plan: Order[] = [];
    for (let t = 0; t < lv.depth; t++) {
      const o = reflex(ahead, 1 - me, r);
      plan.push(o);
      if (t < lv.depth - 1) play(ahead, me, null, o);
    }
    return { f, plan };
  };
  const run = (w: Guess, o: Order) => {
    const f = copyField(w.f);
    let sum = 0;
    for (let t = 0; t < lv.depth; t++) {
      if (verdict(f) < 0) play(f, me, t ? reflex(f, me) : o, w.plan[t]);
      sum += worth(f, me, v.map, lean) * (t === lv.depth - 1 ? 2 : 1);
    }
    // Changing a plan costs a little, so pieces don't dither.
    let cost = 0;
    if (o.piece >= 0) {
      const p = me * EACH + o.piece;
      cost = v.goal[p] >= 0 || v.late[p] >= 0 ? 4 : 1;
    }
    return sum / (lv.depth + 1) - cost;
  };

  const first = world(random);
  const pool = options(v, first.f)
    .map((o) => ({ o, s: sketch(first.f, me, o) + random.next() * 6 }))
    .sort((a, b) => b.s - a.s)
    .slice(0, lv.pool)
    .map((x) => x.o);
  pool.push(HOLD);
  if (!lv.keep) return bestOf(pool, (o) => run(first, o) + random.next() * lv.noise, random)!;
  const kept = pool
    .map((o) => ({ o, s: run(first, o) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, lv.keep)
    .map((x) => x.o);
  if (!kept.includes(HOLD)) kept.push(HOLD);
  const found = sample<Guess, Order>({
    moves: kept,
    world,
    playout: run,
    random,
    nodes: kept.length * lv.worlds,
  });
  return bestOf(found.ranked, (r) => r.score + random.next() * lv.noise, random)!.move;
}
