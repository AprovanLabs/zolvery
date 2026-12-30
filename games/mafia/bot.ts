// Bots weigh every set of players who could be the Mafia against what they
// know and what the table has said, then act on those odds.
import { bestOf, type Random, type Strength } from 'zolvery';
import {
  type Claim,
  canPick,
  canReport,
  canVote,
  findingsLeft,
  type Report,
  type Stance,
  type Statement,
  strikes,
  type View,
} from './rules';

export type BotMove = ['act', number] | ['speak', Statement] | ['vote', number | null];

interface Level {
  /** How much weight talk and votes carry. */
  read: number;
  /** How much randomness sways choices. */
  noise: number;
  /** Chance of bluffing as Mafia. */
  bluff: number;
}
const LEVELS: Record<Strength, Level> = {
  easy: { read: 0.2, noise: 2.5, bluff: 0.2 },
  medium: { read: 0.6, noise: 0.8, bluff: 0.6 },
  hard: { read: 0.8, noise: 0.3, bluff: 0.9 },
};

/** A stable number in [0, 1) for one bot and one question, so it keeps its mind all game. */
function whim(v: View, me: number, salt: number) {
  let h = (Math.imul(me + 1, 2654435761) + salt * 40503 + v.seats.length * 97) >>> 0;
  // The Mafia share what they know of each other, so they agree.
  if (v.seats[me].role === 'mafia')
    v.seats.forEach((s, i) => {
      if (s.role === 'mafia') h = Math.imul(h ^ (i + 11), 16777619) >>> 0;
    });
  else if (v.deeds[0]) h = Math.imul(h ^ (v.deeds[0].target + 5), 16777619) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const idx = (v: View) => v.seats.map((_, i) => i);
const alive = (v: View) => idx(v).filter((i) => !v.seats[i].out);

/** What `me` knows for certain: true for Mafia, false for town. */
function certain(v: View, me: number): (boolean | null)[] {
  const known = v.seats.map((s) =>
    s.role ? s.role === 'mafia' : s.out?.how === 'night' ? false : null,
  );
  if (v.seats[me].role === 'detective') for (const d of v.deeds) known[d.target] = d.hit;
  return known;
}

/** The chance that each player is Mafia, in the eyes of `me`. */
export function odds(v: View, me: number, strength: Strength = 'medium', blind = false): number[] {
  const { read } = LEVELS[strength];
  const n = v.seats.length;
  const known = blind
    ? v.seats.map((s) =>
        s.out?.how === 'night' ? false : s.out && v.reveal && s.role ? s.role === 'mafia' : null,
      )
    : certain(v, me);
  const fixed = idx(v).filter((i) => known[i] === true);
  const open = idx(v).filter((i) => known[i] === null);
  const k = Math.max(0, Math.min(open.length, v.mafia - fixed.length));

  // Evidence that holds whatever the others are: [player, weight if Mafia].
  const lean = new Array<number>(n).fill(0);
  // Evidence between two players: weight when (a is Mafia, b is Mafia).
  const pairs: [number, number, number, number, number, number][] = [];
  const pair = (a: number, b: number, tt: number, tm: number, mt: number, mm: number) =>
    pairs.push([a, b, tt, tm, mt, mm]);

  for (const i of idx(v)) {
    const s = v.seats[i];
    if (s.claim === 'detective' || s.claim === 'doctor') lean[i] -= 0.5;
    if (s.shifted) lean[i] += 1.5;
  }
  for (const role of ['detective', 'doctor'] as Claim[]) {
    const who = idx(v).filter((i) => v.seats[i].claim === role);
    for (let a = 0; a < who.length; a++)
      for (let b = a + 1; b < who.length; b++) pair(who[a], who[b], -4, 0.3, 0.3, -1);
    // Knowing the role is mine settles who is lying.
    if (!blind && v.seats[me].role === role) for (const i of who) if (i !== me) lean[i] += 5;
  }
  for (const r of v.reports) {
    if (r.kind === 'mafia') pair(r.by, r.target, -6, 0.3, 0.3, -2.5);
    else if (r.kind === 'clear') pair(r.by, r.target, 0.3, -6, -0.2, 0.3);
  }
  const talk = (stances: (Stance | null)[], w: number) =>
    stances.forEach((st, a) => {
      if (!st || (!blind && a === me)) return;
      if (st.kind === 'suspect') pair(a, st.target, 0, 0.45 * w, 0.1 * w, -0.3 * w);
      else pair(a, st.target, 0, -0.35 * w, 0, 0.25 * w);
    });
  talk(
    v.seats.map((s) => s.stance),
    read,
  );
  if (strength !== 'easy')
    for (const p of v.past) {
      talk(p.stances, 0.4 * read);
      p.votes.forEach((t, a) => {
        if (t !== null && (blind || a !== me)) pair(a, t, 0, 0.5 * read, 0.15 * read, -0.5 * read);
      });
    }

  const bad = new Array<boolean>(n).fill(false);
  for (const i of fixed) bad[i] = true;
  const sum = new Array<number>(n).fill(0);
  let total = 0;
  let shift = -Infinity;
  const score = () => {
    let w = 0;
    for (let i = 0; i < n; i++) if (bad[i]) w += lean[i];
    for (const [a, b, tt, tm, mt, mm] of pairs) w += bad[a] ? (bad[b] ? mm : mt) : bad[b] ? tm : tt;
    if (w > shift) {
      const f = Math.exp(shift - w);
      total *= f;
      for (let i = 0; i < n; i++) sum[i] *= f;
      shift = w;
    }
    const e = Math.exp(w - shift);
    total += e;
    for (let i = 0; i < n; i++) if (bad[i]) sum[i] += e;
  };
  const walk = (from: number, left: number) => {
    if (!left) return score();
    for (let j = from; j <= open.length - left; j++) {
      bad[open[j]] = true;
      walk(j + 1, left - 1);
      bad[open[j]] = false;
    }
  };
  walk(0, k);
  return sum.map((x) => (total ? x / total : 0));
}

const best = (list: number[], value: (i: number) => number, noise: number, random: Random) =>
  bestOf(list, (i) => value(i) + random.next() * noise, random)!;

/** How many players suspect `i` today, counting findings against them. */
function heat(v: View, i: number) {
  let h = 0;
  for (const s of v.seats) if (!s.out && s.stance?.kind === 'suspect' && s.stance.target === i) h++;
  for (const r of v.reports) if (r.kind === 'mafia' && r.target === i) h += 2;
  return h;
}

const logit = (p: number) => Math.log((p + 0.02) / (1.02 - p));

/** The Mafia member who would pose as the Detective. */
function bluffer(v: View, me: number, level: Level) {
  const crew = idx(v).filter((i) => v.seats[i].role === 'mafia');
  const lead = bestOf(crew, (i) => whim(v, i, 1));
  return lead === me && whim(v, me, 2) < level.bluff;
}

function night(v: View, me: number, strength: Strength, random: Random): number {
  const level = LEVELS[strength];
  const role = v.seats[me].role;
  const options = idx(v).filter((i) => canPick(v, me, i));
  const known = certain(v, me);

  if (role === 'mafia') {
    const mate = v.picks.find((p) => p.target !== null && options.includes(p.target));
    if (mate) return mate.target!;
    const seen = odds(v, me, strength, true);
    return best(
      options,
      (i) => {
        const c = v.seats[i].claim;
        return (c === 'detective' ? 3 : c === 'doctor' ? 1.5 : 0) - seen[i] * 2 * level.read;
      },
      level.noise * 1.5,
      random,
    );
  }
  const p = odds(v, me, strength);
  if (role === 'detective') {
    const fresh = options.filter((i) => known[i] === null);
    return best(fresh.length ? fresh : options, (i) => logit(p[i]) * 0.5, 1 + level.noise, random);
  }
  if (role === 'doctor') {
    return best(
      options,
      (i) => {
        if (i === me) return 0.6;
        return (v.seats[i].claim === 'detective' ? 2.5 : 0) - p[i] * 4;
      },
      1 + level.noise,
      random,
    );
  }
  return best(options, (i) => logit(p[i]), level.noise, random);
}

/** Whom this bot wants out today. */
function mark(v: View, me: number, strength: Strength, random: Random) {
  const level = LEVELS[strength];
  const options = idx(v).filter((i) => canVote(v, me, i));
  const mine = v.seats[me].stance;
  const stick = (i: number) => (mine?.kind === 'suspect' && mine.target === i ? 0.8 : 0);
  if (v.seats[me].role !== 'mafia') {
    const p = odds(v, me, strength);
    const t = best(
      options,
      (i) => logit(p[i]) + Math.min(heat(v, i), 3) * 0.1 + stick(i),
      level.noise,
      random,
    );
    return { target: t, sure: p[t] };
  }
  const seen = odds(v, me, strength, true);
  const crowd = alive(v).length;
  const t = best(
    options,
    (i) => {
      const pull = logit(seen[i]) * 0.7 + heat(v, i) * 0.6 + stick(i);
      if (v.seats[i].role !== 'mafia') return pull;
      // Give up a partner only when the table has already turned on them.
      const doomed = strength === 'hard' && heat(v, i) >= Math.max(3, crowd / 2);
      return doomed ? pull - 1 : pull - 20;
    },
    level.noise,
    random,
  );
  return { target: t, sure: seen[t] };
}

function speak(v: View, me: number, strength: Strength, random: Random): Statement {
  const level = LEVELS[strength];
  const role = v.seats[me].role;
  const had = v.seats[me].claim;
  const rivals = (c: Claim) => idx(v).filter((i) => i !== me && v.seats[i].claim === c);
  const pressed = heat(v, me) >= (alive(v).length > 5 ? 2 : 1);
  const late = alive(v).length <= v.mafia * 2 + 2;
  let claim: Claim | null = null;
  const reports: Report[] = [];
  let stance: Stance | null = null;

  if (role === 'detective') {
    const found = v.deeds.some((d) => d.hit && !v.seats[d.target].out);
    const due = v.deeds.length >= 3 && whim(v, me, 3) < 0.5;
    if (had === 'detective' || found || pressed || late || due || rivals('detective').length) {
      claim = 'detective';
      let left = findingsLeft(v, me);
      for (const d of [...v.deeds].sort((a, b) => +b.hit - +a.hit)) {
        const r: Report = { kind: d.hit ? 'mafia' : 'clear', target: d.target };
        if (left > 0 && canReport(v, me, claim, r) && !reports.some((o) => o.target === r.target)) {
          reports.push(r);
          left--;
        }
      }
    }
  } else if (role === 'doctor') {
    const save = v.deeds.find((d) => d.day === v.day && d.hit);
    if (had === 'doctor' || pressed || rivals('doctor').length || (save && whim(v, me, 4) < 0.5)) {
      claim = 'doctor';
      const d = v.deeds[v.deeds.length - 1];
      if (d && strikes(v)) reports.push({ kind: 'guarded', target: d.target });
    }
  } else if (role === 'mafia') {
    const foe = rivals('detective').find((i) => v.seats[i].role !== 'mafia' && !v.seats[i].out);
    const accused = v.reports.some((r) => r.kind === 'mafia' && r.target === me);
    const counter =
      foe !== undefined &&
      !rivals('detective').some((i) => v.seats[i].role === 'mafia') &&
      (accused ? whim(v, me, 5) < level.bluff + 0.2 : bluffer(v, me, level));
    if (had === 'detective' || counter) {
      claim = 'detective';
      const left = findingsLeft(v, me);
      const told = v.reports.some(
        (r) => r.by === me && r.kind === 'mafia' && !v.seats[r.target].out,
      );
      const free = alive(v).filter(
        (i) =>
          v.seats[i].role !== 'mafia' &&
          canReport(v, me, 'detective', { kind: 'mafia', target: i }),
      );
      if (left > 0 && !told && free.length) {
        const t = foe !== undefined && free.includes(foe) ? foe : random.pick(free);
        reports.push({ kind: 'mafia', target: t });
      }
    }
  }

  const { target, sure } = mark(v, me, strength, random);
  const named = reports.some((r) => r.kind === 'mafia');
  const base = v.mafia / v.seats.length;
  if (!named && (sure > base * 1.4 || random.next() < (heat(v, target) > 0 ? 0.4 : 0.3)))
    stance = { kind: 'suspect', target };
  else if (!named && random.next() < 0.35) {
    const options = idx(v).filter((i) => canVote(v, me, i) && i !== target);
    if (options.length) {
      const p = odds(v, me, strength, role === 'mafia');
      stance = { kind: 'trust', target: best(options, (i) => -logit(p[i]), 1, random) };
    }
  }
  if (!claim && !had && pressed) claim = 'town';
  return { claim: claim === had ? null : claim, stance, reports };
}

export function choose(v: View, me: number, strength: Strength, random: Random): BotMove {
  if (v.phase === 'night') return ['act', night(v, me, strength, random)];
  if (v.phase === 'talk') return ['speak', speak(v, me, strength, random)];
  return ['vote', mark(v, me, strength, random).target];
}
