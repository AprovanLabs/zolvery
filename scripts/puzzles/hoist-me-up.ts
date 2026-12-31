// Generates puzzles for Hoist Me Up by building towers first and hanging a
// snack at the top of each. Kept when few splits of the animals work.
import type { Strength } from 'zolvery';
import {
  CAST,
  heightOf,
  holds,
  type Snack,
  solve,
  towersFor,
  write,
} from '../../games/hoist-me-up/towers';
import { fill } from './bank';

const LEVELS: Record<
  Strength,
  { sizes: number[][]; owned: number; spare: number; most: number; traps: number }
> = {
  easy: {
    sizes: [
      [2, 2],
      [3, 2],
    ],
    owned: 1,
    spare: 1,
    most: 6,
    traps: 2,
  },
  medium: {
    sizes: [
      [3, 2, 2],
      [3, 3, 2],
    ],
    owned: 2,
    spare: 0,
    most: 3,
    traps: 6,
  },
  hard: {
    sizes: [
      [3, 3, 2],
      [3, 3, 3],
    ],
    owned: 1,
    spare: 0,
    most: 2,
    traps: 10,
  },
};

await fill('hoist-me-up', {
  make(level, random) {
    const L = LEVELS[level];
    const pool = random.shuffle(CAST.map((_, i) => i));
    const towers: number[][] = [];
    for (const n of random.pick(L.sizes)) {
      const t: number[] = [];
      for (let i = 0; i < n; i++) {
        const need = n - 1 - i;
        const fit = pool.filter((a) => holds(a) >= need);
        if (!fit.length) return null;
        // Lean toward animals with little strength to spare.
        const snug = fit.filter((a) => holds(a) === need);
        const a = random.pick(snug.length && random.next() < 0.6 ? snug : fit);
        pool.splice(pool.indexOf(a), 1);
        t.push(a);
      }
      const h = heightOf(t);
      if (h < 3 || h > 8) return null;
      towers.push(t);
    }
    const owned = random.shuffle(towers.map((_, i) => i)).slice(0, L.owned);
    const snacks: Snack[] = towers.map((t, i) => ({
      height: heightOf(t),
      owner: owned.includes(i) ? t[t.length - 1] : -1,
    }));
    if (new Set(snacks.map((s) => s.height)).size < snacks.length) return null;
    const cast = [...towers.flat(), ...pool.slice(0, L.spare)].sort((a, b) => a - b);
    const p = { cast, snacks };
    const found = solve(p, L.most + 1);
    if (!found.length || found.length > L.most) return null;
    const traps = snacks.reduce((n, s) => n + towersFor(s, cast, 200).length, 0);
    if (traps < L.traps + snacks.length) return null;
    return write(p, towers);
  },
  same: (p) => p.split(' ').slice(0, 3).join(' '),
});
