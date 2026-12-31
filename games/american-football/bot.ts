import type { Random, Seat, Strength } from 'zolvery';
import {
  ALL,
  CMD,
  canKick,
  eligible,
  FREE,
  gap,
  type Input,
  input,
  kickOdds,
  lane,
  lastChance,
  lead,
  QB,
  RATE,
  room,
  SIDE,
  type State,
  toGo,
} from './field';
import { EDGE, PLAYS } from './plays';

const SKILL = {
  easy: { level: 1, read: 0.2, wait: 1.5, noise: 9, every: 9, juke: 0.15, steer: 0.4 },
  medium: { level: 2, read: 0.6, wait: 1.1, noise: 4, every: 6, juke: 0.5, steer: 0.75 },
  hard: { level: 3, read: 0.95, wait: 0.9, noise: 1.5, every: 4, juke: 0.9, steer: 1 },
};
const WORTH = { run: 0.1, short: 0, mid: 0.25, deep: 0.2 };

/** A steady number in [0, 1) for this down. */
const steady = (s: State, k: number) => {
  const v = Math.sin(s.luck * 917 + k * 31.7 + s.drive) * 43758.5453;
  return v - Math.floor(v);
};

export function choose(s: State, seat: Seat, strength: Strength, random: Random): Input | null {
  const k = SKILL[strength] ?? SKILL.medium;
  const n = s.counts[seat];
  const say = (cmd: number, y = 0) => input({ y, taps: s.taps[seat] }, cmd, n + 1, k.level);
  const hold = (y = 0) => input({ y, taps: s.taps[seat] }, 0, n, k.level);
  if (s.level[seat] !== k.level) return hold();

  if (seat !== s.poss) {
    if (s.phase === 'pick' && !s.called) {
      // Lean against what the offense is likely to want, without seeing its choice.
      const need = toGo(s);
      const u = steady(s, 1);
      const look =
        need <= 3
          ? u < 0.5
            ? 0
            : u < 0.8
              ? 1
              : 2
          : need > 10
            ? u < 0.5
              ? 2
              : u < 0.8
                ? 1
                : 0
            : Math.floor(u * 3);
      return say(CMD.look + look);
    }
    return null;
  }

  if (s.phase === 'pick') {
    // A person on defense gets time to call their own.
    const wait = s.level[1 - seat] ? 1 : s.called ? 0.8 : 4;
    if (s.t < wait * RATE) return null;
    const behind = s.scores[1 - seat] - s.scores[seat];
    if (canKick(s) && (s.left <= 1 || toGo(s) > 3) && kickOdds(s) > 0.5) {
      const last = s.drive >= s.each * 2 - 1;
      if (!(last && behind > 3)) return say(CMD.kick);
    }
    let best = 0;
    let top = -9;
    s.menu.forEach((p, i) => {
      const kind = PLAYS[p].kind;
      let v = EDGE[kind][s.look] * k.read + WORTH[kind] + steady(s, i + 2) * (1.4 - k.read);
      if (kind === 'run' && toGo(s) > 8 && lastChance(s)) v -= 1;
      if (kind === 'short' && toGo(s) > 8 && lastChance(s)) v -= 0.6;
      if (v > top) {
        top = v;
        best = i;
      }
    });
    return say(CMD.pick + best);
  }
  if (s.phase !== 'live') return null;

  if (s.ball === 0) {
    if (s.t < k.wait * RATE || s.t % k.every) return null;
    let best = -1;
    let top = -99;
    for (let i = 1; i <= 4; i++) {
      if (!eligible(s, i)) continue;
      const [tx, ty, f] = lead(s, i);
      let open = Math.min(room(s, i), 6);
      const e = Math.sqrt((s.x[FREE] - tx) ** 2 + (s.y[FREE] - ty) ** 2) - (f / RATE) * 5;
      open = Math.min(open, Math.max(0, e));
      const gain = tx - s.los;
      let v = open * 2.2 + gain * 0.3 + (random.next() - 0.5) * k.noise;
      if (gain >= toGo(s)) v += 2;
      if (gain < 2) v -= 3;
      if (v > top) {
        top = v;
        best = i;
      }
    }
    const hurried = s.t > s.pocket - 6;
    if (best > 0 && (top > 10 || hurried)) return say(CMD.pass + best);
    return null;
  }
  if (s.ball === 2 && s.carrier !== QB) {
    const way = lane(s) * k.steer || 0.01;
    if (!s.juke && steady(s, 9) < k.juke)
      for (let d = SIDE; d < ALL; d++)
        if (s.held[d] === 0 && gap(s, d, s.carrier) < 3.2) return say(CMD.juke, way);
    return hold(way);
  }
  return null;
}
