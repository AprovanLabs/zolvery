import { describe, expect, it } from 'vitest';
import type { Random, Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { free, layout, layoutOf, match, pairs, remaining, shapesFor, start } from './rules';

function dice(seed: number): Random {
  let x = seed;
  const next = () => {
    x = (Math.imul(x, 1103515245) + 12345) >>> 0;
    return x / 4294967296;
  };
  const int = (a: number, b: number) => a + Math.floor(next() * (b - a + 1));
  return {
    next,
    int,
    die: (n = 6) => int(1, n),
    pick: (l) => l[int(0, l.length - 1)],
    shuffle: (l) => {
      const o = l.slice();
      for (let i = o.length - 1; i > 0; i--) {
        const j = int(0, i);
        [o[i], o[j]] = [o[j], o[i]];
      }
      return o;
    },
  };
}

describe('mahjong solitaire', () => {
  it('has sound layouts', () => {
    for (const level of ['easy', 'medium', 'hard'] as Strength[])
      for (let n = 0; n < shapesFor(level); n++) {
        const l = layout(level, n);
        expect(l.spots.length % 2).toBe(0);
        expect(l.spots.length).toBeLessThanOrEqual(136);
        l.spots.forEach((a, i) => {
          const touch = l.spots.filter(
            (b, j) => j !== i && Math.abs(a.x - b.x) < 2 && Math.abs(a.y - b.y) < 2,
          );
          expect(touch.some((b) => b.z === a.z)).toBe(false);
          if (a.z) expect(touch.some((b) => b.z === a.z - 1)).toBe(true);
        });
      }
  });

  it('deals boards that can be cleared', () => {
    const r = dice(7);
    for (const level of ['easy', 'medium', 'hard'] as Strength[])
      for (let k = 0; k < 4; k++) {
        const s = start(level, level, r);
        for (const p of s.path) match(s, p);
        expect(remaining(s.tiles)).toBe(0);
      }
  });

  it('matches free pairs and undoes', async () => {
    const m = await play(game, { daily: false, settings: { level: 'easy' } });
    const l = layoutOf(m.state);
    const n = m.state.tiles.length;
    expect('path' in (await m.view(0))).toBe(false);
    const [a, b] = pairs(l, m.state.tiles)[0];
    const shut = m.state.tiles.findIndex((_, i) => !free(l, m.state.tiles, i));
    const other = m.state.tiles.findIndex(
      (k, i) => free(l, m.state.tiles, i) && k !== m.state.tiles[a],
    );
    expect(await m.refused(['match', [a, shut]])).toMatch(/blocked/);
    expect(await m.refused(['match', [a, other]])).toMatch(/match/);
    expect(await m.refused(['match', [a, a]])).toMatch(/two tiles/);
    await m.move(['match', [a, b]]);
    expect(remaining(m.state.tiles)).toBe(n - 2);
    await m.move(['undo']);
    expect(remaining(m.state.tiles)).toBe(n);
    await m.move(['match', [a, b]]);
    await m.move(['restart']);
    expect(remaining(m.state.tiles)).toBe(n);
  });

  it('hints along a winning line and shuffles', async () => {
    const m = await play(game, { daily: false, settings: { level: 'easy' } });
    await m.move(['hint']);
    expect(m.state.hint).toEqual(m.state.path[0]);
    await m.move(['match', m.state.hint!]);
    const n = remaining(m.state.tiles);
    await m.move(['shuffle']);
    expect(remaining(m.state.tiles)).toBe(n);
    expect(m.state.hints).toBe(2);
    expect(pairs(layoutOf(m.state), m.state.tiles).length).toBeGreaterThan(0);
  });

  it('ranks a daily clear', async () => {
    const m = await play(game, { daily: true });
    const [last, ...rest] = m.state.path.slice().reverse();
    for (const [a, b] of rest) m.state.tiles[a] = m.state.tiles[b] = -1;
    await m.move(['match', last]);
    expect(m.result).toEqual({ winners: [0], label: 'Cleared' });
    expect(await m.entries()).toHaveLength(1);
  });
});
