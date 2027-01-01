// Collects a varied run of yards and orders them so neighbors share no tricks.
import type { Random, Strength } from 'zolvery';
import {
  ALL_TRICKS,
  parse,
  room,
  spell,
  spellWay,
  type Trick,
  write,
} from '../../../games/odd-haul/yard';
import { clash, LEVELS, make } from './make';

export const tricksOf = (line: string): Trick[] => [...room(parse(line).yard).tricks];
const combo = (ts: readonly Trick[]) => ts.slice().sort().join();

/** Makes `count` yards, leaning on the tricks seen least so far. */
export function batch(level: Strength, count: number, rnd: Random) {
  const L = LEVELS[level];
  const seen = new Map<Trick, number>(ALL_TRICKS.map((t) => [t, 0]));
  const combos = new Set<string>();
  const out: string[] = [];
  const share = Math.ceil(((count * L.tricks) / ALL_TRICKS.length) * 1.3);
  const byNeed = () => rnd.shuffle(ALL_TRICKS).sort((a, b) => seen.get(a)! - seen.get(b)!);
  while (out.length < count) {
    const order = byNeed();
    const first = order[rnd.int(0, 2)];
    let set: Trick[] = [];
    for (let tries = 0; tries < 600; tries++) {
      if (tries % 40 === 0) {
        set = [first];
        const extra = level !== 'easy' && rnd.next() < 0.5 ? 1 : 0;
        const pool = order.filter((t) => seen.get(t)! < share);
        const from = rnd.shuffle(pool.length > 6 ? pool : order.slice(0, 12));
        for (const t of from) {
          if (set.length >= L.tricks + extra) break;
          if (!set.some((s) => clash(s, t))) set.push(t);
        }
      }
      const m = make(level, set, rnd, first);
      if (!m) continue;
      const ts = [...m.room.tricks];
      const key = combo(ts);
      if (combos.has(key) && (level !== 'easy' || tries < 300)) continue;
      combos.add(key);
      for (const t of ts) seen.set(t, seen.get(t)! + 1);
      const line = `${spell(write(m.room))}=${spellWay(m.way)}`;
      out.push(line);
      break;
    }
  }
  return out;
}

/** Orders yards so that each shares as few tricks as it can with the days around it. */
export function rotate(lines: string[], rnd: Random): string[] {
  const left = rnd.shuffle(lines).map((line) => ({ line, ts: tricksOf(line) }));
  const out: typeof left = [];
  const shared = (a: Trick[], b: Trick[]) => a.filter((t) => b.includes(t)).length;
  while (left.length) {
    let pick = 0;
    let low = Infinity;
    for (let i = 0; i < left.length; i++) {
      const ts = left[i].ts;
      let cost = 0;
      for (let k = 1; k <= 4 && k <= out.length; k++)
        cost += shared(ts, out[out.length - k].ts) * (k === 1 ? 100 : 6 - k);
      if (out.length && left.length < 6) cost += shared(ts, out[0].ts) * 20;
      if (cost < low) [low, pick] = [cost, i];
    }
    out.push(left.splice(pick, 1)[0]);
  }
  // Swap yards around until no two neighbors share a trick.
  const n = out.length;
  const bad = (i: number) =>
    shared(out[i].ts, out[(i + 1) % n].ts) + shared(out[i].ts, out[(i + n - 1) % n].ts);
  for (let k = 0; k < 20000; k++) {
    const i = k % n;
    if (!bad(i)) continue;
    const j = rnd.int(0, n - 1);
    const before = bad(i) + bad(j);
    [out[i], out[j]] = [out[j], out[i]];
    if (bad(i) + bad(j) > before) [out[i], out[j]] = [out[j], out[i]];
  }
  return out.map((o) => o.line);
}
