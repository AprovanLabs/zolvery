import { describe, expect, it } from 'vitest';
import { withCommas as grouped, distanceKm as km } from 'zolvery';
import { gameData, play } from 'zolvery/test';
import cities from './cities.txt';
import { game } from './game';
import { atlas, best, length, points, REGIONS, readTrips, type Trip } from './trip';

const at = (name: string, lon: number) => ({ name, lat: 0, lon });
const TRIP: Trip = {
  region: 'africa',
  from: at('A', 0),
  to: at('B', 20),
  offer: [at('C', 10), at('D', 5), at('E', 15), at('F', -10), at('G', 30), at('H', 40)],
};
const CONTENT = [TRIP, TRIP, TRIP];

describe('crowflight', () => {
  it('keeps every city on its map', () => {
    const all = atlas(cities);
    const seen = new Set<string>();
    for (const r of Object.keys(REGIONS)) {
      const m = gameData<{ west: number; north: number; kx: number; ky: number }>()[`maps/${r}`];
      expect(all[r].length).toBeGreaterThanOrEqual(40);
      for (const c of all[r]) {
        expect(seen.has(c.name)).toBe(false);
        seen.add(c.name);
        const x = (c.lon - m.west) * m.kx;
        const y = (m.north - c.lat) * m.ky;
        expect(x > 20 && x < 580 && y > 20 && y < 420).toBe(true);
      }
    }
  });

  it('measures and scores trips', () => {
    const paris = { name: 'Paris', lat: 48.86, lon: 2.35 };
    const london = { name: 'London', lat: 51.51, lon: -0.13 };
    expect(Math.abs(km(paris, london) - 344)).toBeLessThan(5);
    expect(best(TRIP).stops).toEqual([1, 0, 2]);
    expect(best(TRIP, [0]).stops).toEqual([0, 1, 2]);
    expect(length(TRIP, [1], false)).toBe(km(TRIP.from, TRIP.offer[1]));
    expect(points(1000, 1000)).toBe(100);
    expect(points(1001, 1000)).toBe(99);
    expect(points(1250, 1000)).toBe(75);
    expect(points(3000, 1000)).toBe(0);
    expect(grouped(12345)).toBe('12,345');
  });

  it('deals the same trips each day and hides unvisited cities', async () => {
    const a = await play(game, { seed: 'day' });
    const b = await play(game, { seed: 'day' });
    expect(a.state.trips).toEqual(b.state.trips);
    expect(new Set(a.state.trips.map((t) => t.region)).size).toBe(3);
    for (const t of a.state.trips) {
      expect(new Set([t.from, t.to, ...t.offer].map((c) => c.name)).size).toBe(8);
    }
    const v = await a.view(0);
    expect(v.offer.every((o) => o.city === null)).toBe(true);
    expect(v).not.toHaveProperty('trips');
    await a.move(['fly', 2]);
    expect((await a.view(0)).offer.filter((o) => o.city)).toHaveLength(1);
  });

  it('keeps practice in the chosen region', async () => {
    for (const region of Object.keys(REGIONS)) {
      const m = await play(game, { daily: false, settings: { region } });
      expect(m.state.trips.every((t) => t.region === region)).toBe(true);
    }
  });

  it('refuses bad moves and content', async () => {
    const m = await play(game, { content: CONTENT });
    expect(await m.refused(['fly', 6])).toMatch(/Choose/);
    expect(await m.refused(['next'])).toMatch(/Finish/);
    await m.move(['fly', 0]);
    expect(await m.refused(['fly', 0])).toMatch(/already/);
    expect(() => readTrips([TRIP])).toThrow(/three trips/);
    expect(() => readTrips([TRIP, TRIP, { ...TRIP, region: 'mars' }])).toThrow(/three trips/);
  });

  it('scores three trips', async () => {
    const m = await play(game, { content: CONTENT });
    for (const i of [3, 4, 5]) await m.move(['fly', i]);
    expect(m.state.done[0].points).toBe(0);
    expect(await m.refused(['fly', 0])).toMatch(/over/);
    await m.move(['next']);
    await m.autoplay();
    expect(m.result).toEqual({ winners: [0], label: 'Scored 200 points' });
    expect(await m.entries()).toMatchObject([{ board: 'today', value: 200 }]);
  });
});
