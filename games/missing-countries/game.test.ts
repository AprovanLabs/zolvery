import { describe, expect, it } from 'vitest';
import { gameData, play } from 'zolvery/test';
import { type Chart, GONE, hide, REGIONS, type Region, readContent } from './atlas';
import { game } from './game';

describe('missing countries', () => {
  it('has a shape for every place on every map', () => {
    const all = gameData();
    for (const id of Object.keys(REGIONS)) {
      const [r] = readContent([all[`regions/${id}`], all.names]);
      const chart: Chart = all[`maps/${id}`];
      for (const p of r.places) expect(chart.shapes[p.id][0].length).toBeGreaterThan(5);
      expect(new Set(hide(r.places, (l) => l.slice())).size).toBe(GONE);
    }
  });

  it('restores found places and charges for hints and misses', async () => {
    const m = await play(game, { daily: false, settings: { region: 'south-america' } });
    const r: Region = m.state.region;
    expect(r.id).toBe('south-america');
    const name = (id: string) => r.places.find((p) => p.id === id)!.name.split('|')[0];
    const [a, b] = m.state.gone.map(name);
    const stay = r.places.filter((p) => !m.state.gone.includes(p.id)).map((p) => name(p.id));
    expect((await m.view(0)).gaps.every((g) => g.name === '')).toBe(true);
    expect(await m.refused(['guess', 'Atlantis'])).toMatch(/isn't a country/);
    await m.move(['guess', a]);
    expect(await m.refused(['guess', a])).toMatch(/already found/);
    await m.move(['hint']);
    expect((await m.view(0)).gaps[1].hint).toBe(b[0]);
    await m.move(['guess', b]);
    expect((await m.view(0)).score).toBe(3);
    await m.move(['guess', 'Japan']);
    expect(m.state.last?.text).toMatch(/isn't on this map/);
    for (const n of stay.slice(0, 4)) await m.move(['guess', n]);
    expect(m.result).toEqual({ winners: [], label: 'Found 2 of 5' });
    expect((await m.view(0)).gaps.every((g) => g.name)).toBe(true);
  });

  it('ranks the daily map and lets the bot finish', async () => {
    const m = await play(game, { daily: true, day: '2027-01-05' });
    await m.autoplay();
    expect(m.result?.label).toBe('Found 5 of 5');
    expect(await m.entries()).toMatchObject([{ board: 'today', value: 10 }]);
  });
});
