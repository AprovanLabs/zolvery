import { describe, expect, it } from 'vitest';
import { gameData, play } from 'zolvery/test';
import { game } from './game';
import { points, type QuizEvent, ROUNDS, readEvents } from './years';

const SET = [1066, 1492, 1776, 1912, 1969].map((year) => ({
  event: `Event ${year}`,
  year,
  topic: 'World',
  note: 'A note.',
}));

describe('name the year', () => {
  it('keeps months of distinct events', () => {
    const all = Object.values(gameData<QuizEvent[]>());
    expect(all.length).toBeGreaterThanOrEqual(100);
    const seen = new Set<string>();
    for (const set of all) for (const e of readEvents(set)) seen.add(e.event);
    expect(seen.size).toBe(all.length * ROUNDS);
  });

  it('scores by distance and forgives older events more', () => {
    expect(points(1969, 1969)).toBe(100);
    expect(points(1969, 1970)).toBeLessThan(100);
    expect(points(1969, 1975)).toBe(points(1969, 1963));
    expect(points(1969, 1800)).toBe(0);
    expect(points(1066, 1086)).toBeGreaterThan(points(1969, 1989));
  });

  it('shares a daily set and hides the years', async () => {
    const a = await play(game, { daily: true, day: '2027-01-01' });
    const b = await play(game, { daily: true, day: '2027-01-01', seed: 'other' });
    const c = await play(game, { daily: true, day: '2027-01-02' });
    expect(a.state.events).toEqual(b.state.events);
    expect(c.state.events).not.toEqual(a.state.events);
    const v = await a.view(0);
    expect(v).not.toHaveProperty('events');
    expect(v).not.toHaveProperty('year');
  });

  it('plays five rounds and ranks the total', async () => {
    const m = await play(game, { daily: true, content: SET });
    expect(await m.refused(['next'])).toMatch(/first/);
    expect(await m.refused(['guess', 0])).toMatch(/year/);
    expect(await m.refused(['guess', 1900.5])).toMatch(/year/);
    for (const [i, e] of SET.entries()) {
      if (i) await m.move(['next']);
      await m.move(['guess', e.year]);
      if (i < 4) expect(await m.refused(['guess', e.year])).toMatch(/over/);
    }
    expect(m.result).toEqual({ winners: [0], label: 'Scored 500 points' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
    expect((await m.view(0)).done[0].year).toBe(1066);
  });

  it('rejects malformed content', () => {
    expect(() => readEvents(SET.slice(1))).toThrow(/5 events/);
    expect(() => readEvents(SET.map((e) => ({ ...e, year: 'x' })))).toThrow(/needs/);
  });

  it('lets a bot finish', async () => {
    const m = await play(game, { daily: false });
    await m.autoplay();
    expect(m.result?.winners).toEqual([0]);
  });
});
