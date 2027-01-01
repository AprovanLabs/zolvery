import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { read, walk } from '../../games/back-for-supper/walk';
import { puzzleBank } from '../../packages/kit/src/play/sheet';
import { HABITS, ranked, tours } from './back-for-supper-solve';

it('stores the best walk of each Back for Supper map, well ahead of hurrying', () => {
  const bank = puzzleBank(readFileSync('games/back-for-supper/puzzles.txt', 'utf8'));
  for (const level of ['easy', 'medium', 'hard'] as const)
    for (let i = 0; i < bank.count(level); i++) {
      const d = read(bank.get(level, i));
      const top = ranked(tours(d), d.daylight)[0].score;
      expect(walk(d, d.best).score).toBe(top);
      expect(walk(d, HABITS.rate(d)).score).toBeLessThanOrEqual(top * 0.8);
      expect(walk(d, HABITS.detour(d)).score).toBeLessThanOrEqual(top * 0.8);
    }
});
