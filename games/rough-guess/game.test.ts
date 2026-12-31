import { describe, expect, it } from 'vitest';
import { gameData, play } from 'zolvery/test';
import { game } from './game';
import { points, type Question, ROUNDS, readAmount, readQuestions, show, worth } from './numbers';

const SET = [10, 200, 3000, 4e6, 5e9].map((answer) => ({
  ask: `How many for ${answer}?`,
  unit: 'things',
  answer,
  topic: 'Measure',
  steps: ['Count them.'],
  source: 'Test',
}));

describe('rough guess', () => {
  it('keeps months of distinct questions', () => {
    const all = Object.values(gameData<Question[]>());
    expect(all.length).toBeGreaterThanOrEqual(90);
    const seen = new Set<string>();
    for (const set of all) for (const q of readQuestions(set)) seen.add(q.ask);
    expect(seen.size).toBe(all.length * ROUNDS);
  });

  it('reads numbers written many ways', () => {
    expect(readAmount('2,500')).toBe(2500);
    expect(readAmount(' 2.5k ')).toBe(2500);
    expect(readAmount('3 million')).toBe(3e6);
    expect(readAmount('3mil')).toBe(3e6);
    expect(readAmount('$4bn')).toBe(4e9);
    expect(readAmount('1e6')).toBe(1e6);
    expect(readAmount('a billion')).toBe(1e9);
    expect(readAmount('half a million')).toBe(5e5);
    expect(readAmount('12 000')).toBe(12000);
    expect(readAmount('lots')).toBeNull();
    expect(readAmount('-4')).toBeNull();
    expect(show(1234)).toBe('1,230');
    expect(show(2.5e9)).toBe('2.5 billion');
    expect(show(999999)).toBe('1 million');
  });

  it('rewards narrow catches and forgives near misses', () => {
    expect(worth(500, 1000)).toBe(100);
    expect(worth(100, 1000)).toBe(72);
    expect(worth(100, 10000)).toBe(32);
    expect(worth(1, 1e9)).toBe(20);
    expect(points(700, 500, 1000)).toBe(100);
    expect(points(1100, 500, 1000)).toBeGreaterThan(40);
    expect(points(1100, 500, 1000)).toBeLessThan(50);
    expect(points(20000, 500, 1000)).toBe(0);
  });

  it('shares a daily set and hides answers', async () => {
    const a = await play(game, { daily: true, day: '2027-01-01' });
    const b = await play(game, { daily: true, day: '2027-01-01', seed: 'other' });
    const c = await play(game, { daily: true, day: '2027-01-02' });
    expect(a.state.questions).toEqual(b.state.questions);
    expect(c.state.questions).not.toEqual(a.state.questions);
    const v = await a.view(0);
    expect(v).not.toHaveProperty('answer');
    expect(v).not.toHaveProperty('questions');
  });

  it('plays five rounds and accepts swapped bounds', async () => {
    const m = await play(game, { daily: true, content: SET });
    expect(await m.refused(['next'])).toMatch(/first/);
    expect(await m.refused(['guess', [0, 5]])).toMatch(/above zero/);
    expect(await m.refused(['guess', [5, 5]])).toMatch(/room/);
    expect(await m.refused(['guess', 'x'])).toMatch(/above zero/);
    for (const [i, q] of SET.entries()) {
      if (i) await m.move(['next']);
      await m.move(['guess', [q.answer * 1.5, q.answer]]);
    }
    expect(m.state.done[0].low).toBe(10);
    expect(m.result).toEqual({ winners: [0], label: 'Scored 500 points' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
  });

  it('lets a bot finish', async () => {
    const m = await play(game, { daily: false });
    await m.autoplay();
    expect(m.result?.winners).toEqual([0]);
  });
});
