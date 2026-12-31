import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import facts from './facts.txt';
import { game } from './game';
import {
  anchorCount,
  best,
  between,
  dailyRounds,
  dice,
  makeRound,
  points,
  type Round,
  readRounds,
  readTopics,
  show,
} from './rounds';

const TOPICS = readTopics(facts);
const ROUND: Round = {
  topic: 'Test',
  prompt: 'A number',
  unit: 'n',
  target: 35,
  facts: [10, 20, 30, 40, 50, 60].map((value) => ({ name: `F${value}`, value })),
};
const CONTENT = [ROUND, ROUND, ROUND, ROUND, ROUND];

describe('either side', () => {
  it('has enough facts on every topic', () => {
    expect(new Set(TOPICS.map((t) => t.name)).size).toBe(TOPICS.length);
    for (const t of TOPICS) {
      expect(new Set(t.facts.map((f) => f.name)).size).toBe(t.facts.length);
      expect(anchorCount(t), t.id).toBeGreaterThanOrEqual(12);
      const chance = dice(3);
      for (let k = 0; k < anchorCount(t); k++) {
        const r = makeRound(t, chance, k);
        const v = r.facts.map((f) => f.value).sort((a, b) => a - b);
        const under = v.filter((x) => x < r.target).length;
        expect(under).toBeGreaterThanOrEqual(2);
        expect(under).toBeLessThanOrEqual(4);
        for (let i = 1; i < v.length; i++)
          expect(t.relative ? (v[i] / v[i - 1] - 1) * 100 : v[i] - v[i - 1]).toBeGreaterThanOrEqual(
            t.gap - 1e-9,
          );
        expect(show(t.unit, r.target)).not.toBe(show(t.unit, v[under]));
        expect(show(t.unit, r.target)).not.toBe(show(t.unit, v[under - 1]));
      }
    }
  });

  it('rotates topics and targets over the days', () => {
    const seen = new Set<string>();
    for (let d = 20000; d < 20180; d++) {
      const rounds = readRounds(dailyRounds(TOPICS, d));
      expect(new Set(rounds.map((r) => r.topic)).size).toBe(5);
      for (const r of rounds)
        seen.add(
          r.facts
            .map((f) => f.name)
            .sort()
            .join(),
        );
    }
    expect(seen.size).toBeGreaterThan(850);
    expect(dailyRounds(TOPICS, 20000)).toEqual(dailyRounds(TOPICS, 20000));
  });

  it('scores pairs', () => {
    expect(best(ROUND)).toEqual([2, 3]);
    expect(points(ROUND, 3, 2)).toBe(100);
    expect(points(ROUND, 1, 3)).toBe(80);
    expect(points(ROUND, 0, 5)).toBe(20);
    expect(points(ROUND, 0, 2)).toBe(0);
    expect(between(1969, 1976, false)).toBe(1972);
    expect(show('kkm', 8516)).toBe('8.5 million km²');
    expect(show('kkm', 358)).toBe('358,000 km²');
    expect(show('lat', -34)).toBe('34° S');
  });

  it('hides values until a pair is picked', async () => {
    const m = await play(game, { content: CONTENT });
    const v = await m.view(0);
    expect(v.names).toHaveLength(6);
    expect(v).not.toHaveProperty('rounds');
    expect(v.done).toEqual([]);
    expect(await m.refused(['next'])).toMatch(/Finish/);
    expect(await m.refused(['pick', [1, 1]])).toMatch(/two different/);
    expect(await m.refused(['pick', [1, 6]])).toMatch(/two different/);
    await m.move(['pick', [1, 3]]);
    expect((await m.view(0)).done[0].points).toBe(80);
    expect(await m.refused(['pick', [2, 3]])).toMatch(/over/);
    await m.autoplay();
    expect(m.result).toEqual({ winners: [0], label: 'Scored 480 points' });
    expect(await m.entries()).toMatchObject([{ board: 'today', value: 480 }]);
  });

  it('plays practice and refuses bad content', async () => {
    const m = await play(game, { daily: false });
    await m.autoplay();
    expect(m.result?.label).toBe('Scored 500 points');
    expect(() => readRounds([ROUND])).toThrow(/five rounds/);
    expect(() => readRounds(CONTENT.map((r) => ({ ...r, target: 99 })))).toThrow(/five rounds/);
  });
});
