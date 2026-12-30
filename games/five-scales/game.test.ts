import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { LENGTHS, scores, settled } from './rules';

async function at(queues: number[][], pans: number[][] = []) {
  const m = await play(game);
  m.state.scales = LENGTHS.map((_, i) => ({ queue: queues[i] ?? [], pans: pans[i] ?? [0, 0] }));
  return m;
}

describe('five scales', () => {
  it('lines up twenty weights', async () => {
    const m = await play(game);
    expect(m.state.scales.map((s) => s.queue.length)).toEqual([3, 3, 4, 5, 5]);
    const all = m.state.scales.flatMap((s) => s.queue).sort((a, b) => a - b);
    expect(all).toEqual([1, 1, 1, 2, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9]);
    expect(m.manifest.shared).toBe(true);
  });

  it('adds the first weight to the mover on that scale', async () => {
    const m = await at([[4, 6, 2], [5]]);
    await m.move(['take', 0]);
    expect(m.turn).toEqual([1]);
    await m.move(['take', 0]);
    expect(m.state.scales[0]).toEqual({ queue: [2], pans: [4, 6] });
    expect(m.state.last).toEqual({ seat: 1, at: 0, weight: 6 });
    expect(scores(m.state)).toEqual([0, 0]);
  });

  it('settles a scale once nothing can change it', () => {
    expect(settled({ queue: [3], pans: [5, 1] })).toBe(true);
    expect(settled({ queue: [4], pans: [5, 1] })).toBe(false);
    expect(settled({ queue: [], pans: [5, 5] })).toBe(true);
  });

  it('refuses bad moves', async () => {
    const m = await at([[4], []]);
    expect(await m.refused(['take', 1])).toMatch(/no weights/);
    expect(await m.refused(['take', 5])).toMatch(/Pick/);
    expect(await m.refused(['take', '0'])).toMatch(/Pick/);
    expect(await m.refused(['take', 0], 1)).toMatch(/turn/);
  });

  it('awards each prize to the heavier side', async () => {
    const m = await at(
      [[3], [], [2]],
      [
        [0, 0],
        [5, 5],
        [0, 0],
        [1, 0],
        [0, 1],
      ],
    );
    await m.move(['take', 0]);
    expect(m.result).toBeNull();
    await m.move(['take', 2]);
    expect(scores(m.state)).toEqual([5, 8]);
    expect(m.result).toEqual({ winners: [1] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 1, value: 1 }]);

    const d = await at(
      [[3], [], [1]],
      [
        [0, 0],
        [4, 0],
      ],
    );
    await d.move(['take', 0]);
    await d.move(['take', 2]);
    expect(d.result).toEqual({ winners: [] });
  });

  it('ends once every scale is decided', async () => {
    const m = await at([[8, 3]]);
    await m.move(['take', 0]);
    expect(m.result).toEqual({ winners: [0] });
  });

  it('finishes at every strength', async () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const m = await play(game, { seats: [level, 'easy'] });
      await m.autoplay(level);
      expect(m.state.scales.every(settled)).toBe(true);
    }
  });

  it('leaves a light weight in front of a heavy one', async () => {
    const m = await at([[], [], [], [2], [1, 9]]);
    expect(await m.bot(0, 'hard')).toEqual(['take', 3]);
  });
});
