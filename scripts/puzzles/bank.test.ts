import { describe, expect, it } from 'vitest';
import { defineGame } from '../../packages/kit/src/core';
import { botTrial, inParallel, playtest, vetted } from './bank';

const coin = defineGame({
  name: 'Coin',
  seats: 2,
  setup: ({ random }) => ({ odds: random.next(), won: -1 }),
  turn: () => 0,
  moves: {
    flip(s: { odds: number; won: number }) {
      s.won = s.odds < 0.5 ? 0 : 1;
    },
  },
  bot: () => ['flip'],
  end: (s) => (s.won < 0 ? null : { winners: [s.won] }),
});

describe('vetting maps', () => {
  it('stops early when a map cannot pass', async () => {
    let n = 0;
    const never = () => {
      n++;
      return 0;
    };
    expect(await playtest('a', never, { games: 10, keep: [0.5, 1] })).toBeNull();
    expect(n).toBe(6);
    expect(await playtest('a', () => 0.5, { games: 4, keep: [0.5, 0.5] })).toBe(0.5);
  });
  it('keeps distinct maps that bots play within bounds', async () => {
    const trial = botTrial(coin, {
      setup: (map, s) => ({ ...s, odds: s.odds - Number(map) / 10 }),
    });
    const { kept, tried } = await vetted(
      'coin',
      'all',
      {
        make: (_, r) => String(r.int(-6, 6)),
        trial,
        games: 30,
        keep: [0.3, 0.7],
      },
      2,
    );
    expect(tried).toBeGreaterThanOrEqual(2);
    expect(new Set(kept.map((k) => k.map)).size).toBe(2);
    for (const k of kept) {
      expect(k.mean).toBeGreaterThanOrEqual(0.3);
      expect(k.mean).toBeLessThanOrEqual(0.7);
    }
  });
});

it('collects seeded puzzles in the same order however they are split', async () => {
  const make = (seed: string) => (seed.endsWith('3') ? null : seed.slice(-1));
  const run = () => {
    const seen = new Set<string>();
    return inParallel('x', make, 'easy', 5, (p) => !seen.has(p) && !!seen.add(p), 1);
  };
  expect(await run()).toEqual(['0', '1', '2', '4', '5']);
});
