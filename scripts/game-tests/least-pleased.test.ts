import { expect, it } from 'vitest';
import type { MiniContext, MiniTap } from 'zolvery';
import { islands } from '../../games/least-pleased/game';
import { left, read, start } from '../../games/least-pleased/island';
import mini from '../../games/least-pleased/mini';

it('fits islands of every level in mini mode and names each move apart', () => {
  const ctx = { me: 0, myTurn: true, watching: false, result: null } as unknown as MiniContext;
  for (const level of ['easy', 'medium', 'hard'] as const)
    for (let i = 0; i < islands.count(level); i += 10) {
      const { best, ...s } = read(islands.get(level, i));
      for (const own of [start(s), best]) {
        const v = mini.view(
          { ...s, way: i % 4, own, past: [start(s)], best: null },
          { ...ctx, draft: i % 3 },
        );
        const part = v.parts![0];
        if (!('scene' in part)) throw new Error('No island');
        expect(part.scene.shapes.length).toBeLessThanOrEqual(150);
        const labels = (v.moves as MiniTap[])
          .filter((t) => t.move)
          .map((t) => (t.a11y as { label: string }).label);
        expect(new Set(labels).size).toBe(labels.length);
        expect(labels.some((l) => l.startsWith('Finish'))).toBe(!left(own));
      }
    }
});
