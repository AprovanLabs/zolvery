import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { LOOKS, N, PATHS, suspects, tracks, where } from './laps';

describe('midnight laps', () => {
  it('ages tracks by pace', () => {
    const cat = { who: 1, start: 10, way: 1 as const };
    expect(where(cat, 20, 2)).toBe(14);
    expect([10, 9, 8, 7, 0, 19].map((s) => tracks(cat, 20, 0, s))).toEqual([0, 1, 1, 2, 5, -1]);
    expect(where({ who: 2, start: 1, way: -1 }, 20, 1)).toBe(18);
  });

  it('draws closed paths', () => {
    for (const p of PATHS) {
      expect(new Set(p).size).toBe(p.length);
      expect(p.length).toBeGreaterThan(15);
      p.forEach((a, i) => {
        const b = p[(i + 1) % p.length];
        const d = Math.abs(Math.floor(a / N) - Math.floor(b / N)) + Math.abs((a % N) - (b % N));
        expect(d).toBe(1);
      });
    }
  });

  it('opens each round with a real choice', async () => {
    for (let i = 0; i < 4; i++) {
      const m = await play(game, { seed: `l${i}` });
      for (const r of m.state.rounds) {
        const n = PATHS[r.path].length;
        expect(r.first.age).toBeGreaterThan(1);
        const open = new Set(suspects(n, [r.first]).map((x) => where(x, n, 0)));
        expect(open.size).toBeGreaterThan(2);
      }
    }
  });

  it('hides the runner and refuses bad moves', async () => {
    const m = await play(game);
    expect((await m.view(0)).runner).toBeNull();
    expect(await m.refused(['look', 99])).toMatch(/path/);
    expect(await m.refused(['next'])).toMatch(/looking/);
  });

  it('scores three rounds', async () => {
    const m = await play(game, { daily: true });
    const [a, b, c] = m.state.rounds;
    const spot = (r: typeof a, t: number, off = 0) => {
      const n = PATHS[r.path].length;
      return (where(r.runner, n, t) + off) % n;
    };
    await m.move(['look', spot(a, 0)]);
    expect((await m.view(0)).runner).toEqual(a.runner);
    expect(await m.refused(['look', 0])).toMatch(/over/);
    await m.move(['next']);
    await m.move(['look', spot(b, 0, 1)]);
    await m.move(['look', spot(b, 1)]);
    await m.move(['next']);
    for (let t = 0; t < LOOKS; t++) await m.move(['look', spot(c, t, 1)]);
    expect(m.result?.label).toBe('Caught 2 of 3 for 9 points (1 2 ×)');
    expect(await m.entries()).toMatchObject([{ board: 'today', value: 9 }]);
  });
});
