import type { Random, Seat, Strength } from 'zolvery';
import {
  attacking,
  CMD,
  canKick,
  drivesLeft,
  history,
  type Input,
  input,
  kickOdds,
  lastChance,
  type State,
  toGo,
} from './field';
import { ATTACKS, BOOK, COVERS, copyPlan, edgeOf, job, type Plan, pack, WIDE } from './plan';

const SKILL = {
  easy: { level: 1, read: 0.2, habit: 1.3 },
  medium: { level: 2, read: 0.8, habit: 0.9 },
  hard: { level: 3, read: 1.2, habit: 0.3 },
};

/** A steady number in [0, 1) for this down. */
const steady = (s: State, k: number) => {
  let v = Math.imul((s.luck + 1) * 31 + k * 7919 + s.n * 104729, 0x9e3779b1);
  v = Math.imul(v ^ (v >>> 15), 0x85ebca6b);
  v ^= v >>> 13;
  return (v >>> 0) / 4294967296;
};

const flip = (p: Plan): Plan => ({
  ...p,
  jobs: p.jobs.map((j) =>
    job(
      j.kind,
      j.pts.map(([x, y]) => [x, WIDE - y] as const),
      j.on,
    ),
  ),
});

/**
 * Picks a call from what the other side has done before and from the
 * situation. It never looks at the plan they are sketching now.
 */
export function planFor(s: State, seat: Seat, strength: Strength): Plan {
  const k = SKILL[strength] ?? SKILL.medium;
  const side = s.team[seat];
  const off = attacking(s, seat);
  const seen = history(s, 1 - side, !off);
  const mine = history(s, side, off);
  const need = toGo(s);
  const habit = Math.floor(s.style / [1, 3, 9, 27][side * 2 + (off ? 0 : 1)]) % 3;

  let best = 0;
  let top = -99;
  for (let i = 0; i < 3; i++) {
    let v = steady(s, i + side * 5) * 2.4;
    if (i === habit) v += k.habit;
    seen.forEach((o, n) => {
      const edge = off ? edgeOf(ATTACKS[i], COVERS[o]) : -edgeOf(ATTACKS[o], COVERS[i]);
      v += (edge * k.read * (n + 1)) / seen.length;
    });
    if (k.level > 1) {
      if (mine[mine.length - 1] === i) v -= 0.4;
      const long = need >= 8 && lastChance(s);
      if (off) v += i === 0 ? (need <= 3 ? 0.8 : long ? -1.2 : 0) : i === 2 && long ? 0.8 : 0;
      else v += i === 2 ? (long ? 0.8 : 0) : i === 1 && need <= 3 ? 0.6 : 0;
    }
    if (v > top) {
      top = v;
      best = i;
    }
  }
  const book = BOOK[off ? ATTACKS[best] : COVERS[best]];
  let p = copyPlan(book[Math.floor(steady(s, 11) * book.length)]);
  if (off && steady(s, 12) < 0.5) p = flip(p);
  p.ctrl = -1;
  if (off && canKick(s) && kickOdds(s) > 0.5) {
    const behind = s.scores[1 - side] - s.scores[side];
    const last = drivesLeft(s, side) <= 1;
    p.kick = (s.left <= 1 || need > 5) && !(last && behind > 3);
  }
  return p;
}

export function choose(s: State, seat: Seat, strength: Strength, _random?: Random): Input | null {
  const k = SKILL[strength] ?? SKILL.medium;
  const n = s.counts[seat];
  const pad = { taps: s.taps[seat] };
  // The whole plan travels, and the rules keep the part this seat plans for.
  if (s.phase === 'plan' && !s.ready[seat])
    return input(pad, CMD.ready, n + 1, k.level, `${s.n}:${pack(planFor(s, seat, strength))}`);
  // Takes over from a person who left.
  if (s.level[seat] !== k.level) return input(pad, 0, n, k.level);
  return null;
}
