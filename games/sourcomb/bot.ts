// Bots weigh every possible set of wasps against the combs, votes, and talk
// so far. The Scout hides what it knows, and wasps play to blend in.
import {
  bestOf,
  deduce,
  type GroupClue,
  type PairClue,
  type Random,
  type Strength,
  type Suspicion,
  seatOrder,
  whim,
} from 'zolvery';
import {
  combNow,
  crewSizes,
  filled,
  GOAL,
  isWasp,
  namesFor,
  needed,
  type Role,
  rejected,
  type Statement,
  score,
  seenWasp,
  soured,
  spoiled,
  TRIES,
  type View,
  waspsFor,
} from './rules';

export type BotMove =
  | ['propose', number[]]
  | ['speak', Statement]
  | ['vote', boolean]
  | ['fill', boolean]
  | ['guess', number];

const LEVELS: Record<Strength, { read: number; noise: number; sly: number }> = {
  easy: { read: 0.3, noise: 0.5, sly: 0.2 },
  medium: { read: 0.7, noise: 0.3, sly: 0.6 },
  hard: { read: 1, noise: 0.15, sly: 0.9 },
};

const roleOf = (v: View, me: number) => v.seats[me].seen as Role;
const all = (v: View) => seatOrder(v.seats.length);
const mood = (v: View, me: number, salt: number) => whim(v.lot, me, salt);

/** What `me` knows for certain. */
function certain(v: View, me: number): (boolean | null)[] {
  const role = roleOf(v, me);
  const wasp = isWasp(role);
  const blind = wasp
    ? role === 'stray' || v.special.includes('stray')
    : v.special.includes('shade');
  return v.seats.map((s, i) => {
    if (i === me) return wasp;
    if (s.seen === 'foe') return true;
    if (wasp) return blind ? null : false;
    if (role === 'scout') return blind ? null : false;
    return null;
  });
}

/** Beliefs about who the wasps are. With `open`, from the public record alone. */
export function believe(
  v: View,
  me: number,
  strength: Strength = 'medium',
  open = false,
): Suspicion {
  const n = v.seats.length;
  const { read } = LEVELS[strength];
  const role = roleOf(v, me);
  const known = open ? v.seats.map((_, i) => (i === me ? false : null)) : certain(v, me);
  const lean = new Array<number>(n).fill(0);
  const pairs: PairClue[] = [];
  const groups: GroupClue[] = [];
  const most = waspsFor(n);

  if (!open && role === 'guard')
    groups.push({ seats: all(v).filter((i) => v.seats[i].seen === 'maybe'), weights: [-9, 0, -9] });

  for (const r of filled(v)) {
    const f = soured(r);
    const own = !open && v.mine[r.comb] ? 1 : 0;
    const crew = open ? r.crew : r.crew.filter((i) => i !== me);
    const left = f - own;
    const need = needed(n, r.comb);
    const weights: number[] = [];
    for (let k = 0; k <= crew.length; k++) {
      if (k < left) weights.push(-Infinity);
      else if (k === 0) weights.push(0);
      else if (k < need) weights.push(-0.1);
      else if (f < need) weights.push((n <= 6 ? -0.5 : -0.9) * (0.5 + read / 2));
      else weights.push(k === left ? 0 : -0.5 * (k - left));
    }
    groups.push({ seats: crew, weights });
  }

  if (strength !== 'easy') {
    // Only recent votes, to keep the work bounded.
    const recent = v.rounds.slice(-8);
    for (const r of recent) {
      const w = (n <= 6 ? 0.1 : 0.2) * read;
      // Leaders tend to bring their own side.
      for (const t of r.crew)
        if (t !== r.leader && r.leader !== me) pairs.push([r.leader, t, 0, -w, 0, w]);
      if (r.cards && spoiled(n, r))
        for (let i = 0; i < n; i++)
          if (i !== me && !r.crew.includes(i)) lean[i] += (r.votes[i] ? 0.2 : -0.15) * read;
    }
  }

  const claimants = all(v).filter((i) => v.seats[i].claim === 'scout');
  for (let a = 0; a < n; a++) {
    if (a === me) continue;
    const s = v.seats[a];
    if (s.stance) {
      const w = 0.3 * read;
      if (s.stance.kind === 'suspect') pairs.push([a, s.stance.target, 0, w, 0, -w]);
      else pairs.push([a, s.stance.target, 0, -w, 0, w / 2]);
    }
    if (s.claim === 'scout') {
      if (!open && (role === 'scout' || (role === 'guard' && s.seen !== 'maybe'))) lean[a] += 6;
      else {
        lean[a] += claimants.length > 1 ? 0.8 : 0.2;
        for (const t of s.named) pairs.push([a, t, -3, 0.4, 0.1, -1]);
      }
    } else if (s.claim === 'guard') {
      if (!open && role === 'guard') lean[a] += 6;
      else if (!open && role === 'scout') lean[a] += s.named.includes(me) ? -3 : 6;
      groups.push({ seats: s.named, weights: [-1.5, 0.3, -1.5] });
    }
  }
  for (let x = 0; x < claimants.length; x++)
    for (let y = x + 1; y < claimants.length; y++)
      pairs.push([claimants[x], claimants[y], -5, 0, 0, -1]);

  return deduce({ known, count: most, lean, pairs, groups });
}

/** How much of the truth a Scout lets show. */
const candor = (v: View, me: number, strength: Strength) => {
  const { bad } = score(v, v.seats.length);
  if (v.seats[me].claim === 'scout') return 1;
  const base = strength === 'easy' ? 0.6 : strength === 'medium' ? 0.35 : 0.3;
  const big = Math.max(0, v.seats.length - 6) * 0.1;
  return bad >= GOAL - 1 ? 0.8 : Math.min(0.8, base + big);
};

/** The reading a bot acts on in public. */
function outlook(v: View, me: number, strength: Strength) {
  const role = roleOf(v, me);
  const truth = believe(v, me, strength);
  if (role !== 'scout' && !isWasp(role)) return { truth, shown: truth, mix: 0 };
  const shown = believe(v, me, strength, true);
  return { truth, shown, mix: role === 'scout' ? candor(v, me, strength) : 0 };
}

function pickCrew(v: View, me: number, strength: Strength, random: Random): number[] {
  const n = v.seats.length;
  const c = combNow(v);
  const size = crewSizes(n)[c];
  const need = needed(n, c);
  const { noise, sly } = LEVELS[strength];
  const role = roleOf(v, me);
  const { truth, shown, mix } = outlook(v, me, strength);
  const others = all(v).filter((i) => i !== me);
  const jitter = v.seats.map(() => random.next() * noise);
  const crew = [me];

  if (isWasp(role)) {
    const mates = others.filter((i) => seenWasp(v.seats[i]));
    const want =
      need === 2
        ? 1
        : c > 0 && mates.length && shown.odds[me] > 0.6 && random.next() < sly
          ? -1
          : 0;
    if (want === 1 && mates.length)
      crew.push(bestOf(mates, (i) => -shown.odds[i] + jitter[i], random)!);
    if (want === -1) crew[0] = bestOf(mates, (i) => -shown.odds[i] + jitter[i], random)!;
    while (crew.length < size) {
      const rest = others.filter((i) => !crew.includes(i));
      crew.push(
        bestOf(rest, (i) => -shown.odds[i] - (seenWasp(v.seats[i]) ? 0.6 : 0) + jitter[i], random)!,
      );
    }
    return crew;
  }
  while (crew.length < size) {
    const rest = others.filter((i) => !crew.includes(i));
    crew.push(
      bestOf(
        rest,
        (i) => {
          const t = [...crew, i];
          const risk = mix
            ? mix * truth.risk(t, need) + (1 - mix) * shown.risk(t, need)
            : truth.risk(t, need);
          return -risk + jitter[i] * 0.6;
        },
        random,
      )!,
    );
  }
  return crew;
}

/** How willing this bot is to approve the crew. Above 0 approves. */
function leaning(v: View, me: number, strength: Strength, o = outlook(v, me, strength)): number {
  const n = v.seats.length;
  const c = combNow(v);
  const need = needed(n, c);
  const tries = rejected(v);
  const role = roleOf(v, me);
  const { good, bad } = score(v, n);
  const last = tries >= TRIES - 1;
  const inside = v.crew.includes(me);

  if (isWasp(role)) {
    if (v.leader === me) return 1;
    const foes = v.crew.filter((i) => seenWasp(v.seats[i])).length;
    const unsure = role === 'stray' || v.special.includes('stray');
    const armed = foes >= need || (unsure && foes + 1 >= need && foes > 0);
    // Turning down the last crew wins outright.
    if (last) return strength === 'easy' ? 0.3 : -1;
    const whimNow = mood(v, me, 10 + v.rounds.length);
    if (armed) {
      if (inside || good >= GOAL - 1 || whimNow < (n <= 6 ? 0.9 : 0.4)) return 0.5;
      return 0.05 - o.shown.risk(v.crew, need) + 0.5 + tries * 0.05;
    }
    if (good >= GOAL - 1) return -1;
    // Look like a careful bee.
    return (
      (n <= 6 ? 0.5 : 0.75) - o.shown.risk(v.crew, need) + tries * 0.06 + (whimNow - 0.5) * 0.4
    );
  }

  if (last) return 1;
  if (v.leader === me) return 1;
  const { truth, shown, mix } = o;
  const real = truth.risk(v.crew, need);
  const risk = mix ? mix * real + (1 - mix) * shown.risk(v.crew, need) : real;
  if (role === 'scout' && real > 0.5 && (bad >= GOAL - 1 || (inside && tries < 2))) return -0.4;
  if (role === 'scout' && real === 0 && n >= 7) return 0.4;

  const k = waspsFor(n);
  // Chances of 0 and 1 wasps among the strangers on a crew picked at random.
  const size = v.crew.length - (inside ? 1 : 0);
  let p0 = 1;
  let p1 = 0;
  for (let j = 0; j < size; j++) {
    const q = k / (n - 1);
    p1 = p1 * (1 - q) + p0 * q;
    p0 *= 1 - q;
  }
  let bar = (need === 2 ? 1 - p0 - p1 : 1 - p0) + (n <= 6 ? 0.03 : -0.04);
  if (c === 0 && !v.rounds.length) bar += 0.1;
  bar += tries * 0.06;
  bar += inside ? 0.06 : -0.06;
  if (bad >= GOAL - 1) bar -= 0.05;
  // Heed the table a little.
  let talk = 0;
  v.seats.forEach((s, i) => {
    if (i !== me && s.lean !== null) talk += (s.lean ? 1 : -1) * (1 - truth.odds[i]);
  });
  return bar - risk + Math.max(-0.15, Math.min(0.15, talk * 0.05));
}

function speak(v: View, me: number, strength: Strength, random: Random): Statement {
  const n = v.seats.length;
  const role = roleOf(v, me);
  const o = outlook(v, me, strength);
  const { noise, sly } = LEVELS[strength];
  const c = combNow(v);
  const { good, bad } = score(v, n);
  const l = leaning(v, me, strength, o);
  const said: Statement = {};
  if (Math.abs(l) > 0.12 && random.next() < 0.75) said.lean = l > 0;
  if (isWasp(role) && rejected(v) >= TRIES - 1) said.lean = null;

  const others = all(v).filter((i) => i !== me);
  const had = v.seats[me].stance;
  const odds = (i: number) =>
    isWasp(role)
      ? o.shown.odds[i] - (seenWasp(v.seats[i]) ? 0.5 : 0)
      : o.mix
        ? o.mix * o.truth.odds[i] + (1 - o.mix) * o.shown.odds[i]
        : o.truth.odds[i];

  if (c > 0 && random.next() < 0.6) {
    const t = bestOf(others, (i) => odds(i) + random.next() * noise, random)!;
    if (odds(t) > waspsFor(n) / (n - 1) + 0.12 && had?.target !== t)
      said.stance = { kind: 'suspect', target: t };
    else if (!had && random.next() < 0.4) {
      const f = bestOf(others, (i) => -odds(i) + random.next() * noise, random)!;
      said.stance = { kind: 'trust', target: f };
    }
  }

  if (v.seats[me].claim) return said;
  const rival = others.some((i) => v.seats[i].claim === 'scout');
  const count = namesFor(n, v.special, 'scout');
  if (role === 'guard') {
    const two = others.filter((i) => v.seats[i].seen === 'maybe');
    // Speaking up as the Guard draws the Stinger's eye away from the Scout.
    if (two.length === 2 && c >= 2 && mood(v, me, 3) < 0.25 + sly * 0.3) {
      said.claim = 'guard';
      said.named = two;
    }
  } else if (role === 'scout') {
    if (rival) {
      said.claim = 'scout';
      said.named = others.filter((i) => v.seats[i].seen === 'foe').slice(0, count);
    }
  } else if (isWasp(role) && role !== 'stray') {
    const mates = all(v).filter((i) => seenWasp(v.seats[i]));
    const liar = bestOf(mates, (i) => whim(v.lot, i, 5));
    const exposed =
      rival && others.some((i) => v.seats[i].claim === 'scout' && v.seats[i].named.includes(me));
    const bluff = liar === me && bad >= 1 && good >= 1 && whim(v.lot, 6) < sly * 0.25;
    if (
      !v.seats.some((s, i) => s.claim === 'scout' && seenWasp(v.seats[i])) &&
      (exposed || bluff)
    ) {
      const pool = others
        .filter((i) => !seenWasp(v.seats[i]))
        .sort(
          (a, b) =>
            (v.seats[b].claim ? 1 : 0) - (v.seats[a].claim ? 1 : 0) ||
            o.shown.odds[b] - o.shown.odds[a],
        );
      const named = [...pool, ...mates.filter((i) => i !== me)].slice(0, count);
      if (named.length === count) {
        said.claim = 'scout';
        said.named = named;
      }
    }
  }
  return said;
}

function sour(v: View, me: number, strength: Strength, random: Random): boolean {
  const n = v.seats.length;
  const role = roleOf(v, me);
  if (!isWasp(role)) return false;
  const c = combNow(v);
  const need = needed(n, c);
  const { good, bad } = score(v, n);
  const { sly } = LEVELS[strength];
  const mates = v.crew.filter((i) => seenWasp(v.seats[i]));
  const unsure = role === 'stray' || v.special.includes('stray');
  const urgent = good >= GOAL - 1 || bad >= GOAL - 1;

  if (mates.length < need) return unsure && (urgent || random.next() < 0.5);
  // At large tables wasps sometimes wait for a better moment, even late.
  const wait = n >= 8 ? (n - 7) * 0.12 : 0;
  const held = whim(v.lot, c, 78) < wait;
  if (need === 2) return !held && (urgent || whim(v.lot, c, 77) >= 0.4);
  if (role === 'stray') return urgent || random.next() < 0.6;
  // One wasp sours, so two cards don't give both away.
  const chosen = bestOf(mates, (i) => whim(v.lot, c, i));
  if (mates.length > need && chosen !== me && strength !== 'easy') return false;
  if (urgent) return !held;
  // Lie low now and then, more often in a crew of two.
  const hide =
    n <= 6
      ? (v.crew.length === 2 ? 0.3 : 0.12) * (0.5 + sly * 0.6)
      : Math.min(0.6, 0.25 + (n - 7) * 0.12);
  return whim(v.lot, c, 77) >= hide;
}

/** Whom the Stinger takes for the Scout. */
export function hunt(v: View, strength: Strength, random: Random): number {
  const n = v.seats.length;
  const bees = all(v).filter((i) => !seenWasp(v.seats[i]));
  const foes = (list: number[]) => list.filter((i) => seenWasp(v.seats[i])).length;
  const { noise } = LEVELS[strength];
  const points = (i: number) => {
    const s = v.seats[i];
    let p = 0;
    if (s.claim === 'scout') p += 6 + 4 * foes(s.named);
    if (s.claim === 'guard') p -= 10;
    if (s.stance) {
      const hit = seenWasp(v.seats[s.stance.target]);
      p += (s.stance.kind === 'suspect') === hit ? 1 : -0.7;
    }
    for (const r of v.rounds) {
      const f = foes(r.crew);
      const dirty = f >= needed(n, r.comb);
      if (r.leader === i) p += f === 0 ? 1.2 : -1.3 * f;
      else if (!r.crew.includes(i)) p += (r.votes[i] ? -1 : 1) * (dirty ? 0.8 : -0.4);
      else if (r.votes[i] && dirty) p -= 0.5;
      const l = r.leans[i];
      if (l !== null && r.leader !== i) p += (l ? -1 : 1) * (dirty ? 0.4 : -0.2);
    }
    return p;
  };
  // Evidence grows with the number of rounds, so weigh it per round.
  const per = 4 / Math.max(4, v.rounds.length);
  return bestOf(bees, (i) => points(i) * per + random.next() * (5 + noise * 8), random)!;
}

export function choose(v: View, me: number, strength: Strength, random: Random): BotMove {
  if (v.phase === 'pick') return ['propose', pickCrew(v, me, strength, random)];
  if (v.phase === 'talk') return ['speak', speak(v, me, strength, random)];
  if (v.phase === 'fill') return ['fill', sour(v, me, strength, random)];
  if (v.phase === 'guess') return ['guess', hunt(v, strength, random)];
  const l = leaning(v, me, strength);
  if (Math.abs(l) >= 1) return ['vote', l > 0];
  const said = v.seats[me].lean;
  const stick = said === null ? 0 : said ? 0.1 : -0.1;
  return ['vote', l + stick + (random.next() - 0.5) * LEVELS[strength].noise > 0];
}
