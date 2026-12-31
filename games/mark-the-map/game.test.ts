import { describe, expect, it } from 'vitest';
import { type MapChart, onChart } from 'zolvery';
import { gameData, play } from 'zolvery/test';
import { game } from './game';
import { DAYS, type Place, points, REGIONS, ROUNDS } from './places';

const paris: Place = {
  region: 'europe',
  name: 'Paris',
  lat: 48.86,
  lon: 2.35,
  level: 1,
  where: 'France',
  clue: 'Home of the Eiffel Tower',
};
const FIVE = [0, 1, 2, 3, 4].map((i) => ({ ...paris, name: `Place ${i}`, clue: `Clue ${i}` }));

describe('mark the map', () => {
  it('keeps every place on its map and repeats none for months', () => {
    const data = gameData();
    const bad: string[] = [];
    for (const r of Object.keys(REGIONS)) {
      const m: MapChart = data[`maps/${r}`];
      const list: Place[] = data[`regions/${r}`];
      expect(list.length).toBeGreaterThanOrEqual(40);
      for (const p of list) {
        const { x, y } = onChart(m, p);
        if (p.region !== r || x < 10 || x > 590 || y < 10 || y > 490) bad.push(p.name);
      }
    }
    expect(bad).toEqual([]);
    const days: Place[][] = Object.keys(data)
      .filter((k) => k.startsWith('days/'))
      .flatMap((k) => data[k]);
    expect(days).toHaveLength(DAYS);
    expect(new Set(days.flat().map((p) => p.name)).size).toBe(DAYS * ROUNDS);
    expect(days.every((d) => new Set(d.map((p) => p.region)).size === ROUNDS)).toBe(true);
    expect(days.every((d) => d[0].level <= d[4].level)).toBe(true);
  });

  it('scores by distance', () => {
    expect(points(0, 'europe')).toBe(100);
    expect(points(40, 'europe')).toBe(100);
    expect(points(200, 'europe')).toBeGreaterThan(70);
    expect(points(600, 'europe')).toBeLessThan(points(300, 'europe'));
    expect(points(600, 'africa')).toBeGreaterThan(points(600, 'europe'));
    expect(points(2000, 'europe')).toBe(0);
  });

  it('deals the same places on one day and hides the answer', async () => {
    const a = await play(game, { day: '2027-01-05' });
    const b = await play(game, { day: '2027-01-05', seed: 'other' });
    const c = await play(game, { day: '2027-01-06' });
    expect(a.state.places).toEqual(b.state.places);
    expect(a.state.places[0].name).not.toBe(c.state.places[0].name);
    const m = await play(game, { content: FIVE });
    const v = await m.view(0);
    expect(v.prompt).toBe('Clue 0');
    expect(JSON.stringify(v)).not.toMatch(/Place 0|48\.86|France/);
  });

  it('keeps practice in the chosen region', async () => {
    const m = await play(game, { daily: false, settings: { region: 'oceania' } });
    expect(m.state.places.every((p) => p.region === 'oceania')).toBe(true);
    const mixed = await play(game, { daily: false });
    expect(new Set(mixed.state.places.map((p) => p.region)).size).toBe(ROUNDS);
    await mixed.autoplay();
    expect(mixed.result?.winners).toEqual([0]);
  });

  it('refuses bad moves', async () => {
    const m = await play(game, { content: FIVE });
    expect(await m.refused(['mark', { lat: 100, lon: 0 }])).toMatch(/Choose/);
    expect(await m.refused(['mark', 'here'])).toMatch(/Choose/);
    expect(await m.refused(['next'])).toMatch(/first/);
    await m.move(['mark', { lat: 48.86, lon: 2.35 }]);
    expect(await m.refused(['mark', { lat: 0, lon: 0 }])).toMatch(/already/);
  });

  it('adds up five guesses', async () => {
    const m = await play(game, { content: FIVE });
    for (let i = 0; i < ROUNDS; i++) {
      if (i) await m.move(['next']);
      await m.move(['mark', i ? { lat: 48.86, lon: 2.35 } : { lat: 60, lon: 30 }]);
    }
    expect(m.result).toEqual({ winners: [0], label: 'Scored 400 points' });
    expect(await m.entries()).toMatchObject([{ board: 'today', value: 400 }]);
  });
});
