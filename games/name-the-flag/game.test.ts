import { describe, expect, it } from 'vitest';
import { gameData, play } from 'zolvery/test';
import { countries, DAYS, type Flag, named, plain, ROUNDS, suggest, worth } from './flags';
import { game } from './game';

const flag = (code: string, name: string): Flag => ({
  code,
  name,
  region: 'Western Europe',
  continent: 'europe',
  level: 1,
  art: `a${code}`,
});
const FIVE = [
  flag('fr', 'France'),
  flag('de', 'Germany'),
  flag('nl', 'Netherlands'),
  flag('be', 'Belgium'),
  flag('cd', 'DR Congo'),
];

describe('name the flag', () => {
  it('has a picture and a name for every flag', () => {
    const data = gameData();
    const keys = Object.keys(data);
    const days: Flag[][] = keys.filter((k) => k.startsWith('days/')).flatMap((k) => data[k]);
    expect(days).toHaveLength(DAYS);
    expect(new Set(days.flat().map((f) => f.code)).size).toBe(DAYS * ROUNDS);
    const all: Flag[] = keys.filter((k) => k.startsWith('continents/')).flatMap((k) => data[k]);
    expect(all).toHaveLength(countries().length);
    const known = new Set(countries().map((c) => c.code));
    const bad = all.filter(
      (f) => !known.has(f.code) || !String(data[`art/${f.art}`]).startsWith('data:image/'),
    );
    expect(bad).toEqual([]);
  });

  it('matches typed names', () => {
    expect(plain("Côte d'Ivoire")).toBe('cote divoire');
    expect(named('the netherlands')[0].code).toBe('nl');
    expect(named('St. Lucia')[0].code).toBe('lc');
    expect(named('usa')[0].code).toBe('us');
    expect(suggest('ger')[0].name).toBe('Germany');
    expect(
      suggest('korea')
        .map((c) => c.code)
        .sort(),
    ).toEqual(['kp', 'kr']);
    expect(worth(1, true)).toBe(40);
  });

  it('hides the answer and scores tries and hints', async () => {
    const m = await play(game, { content: FIVE });
    expect(JSON.stringify(await m.view(0))).not.toMatch(/France|Western/);
    expect(await m.refused(['guess', 'Atlantis'])).toMatch(/list/);
    expect(await m.refused(['next'])).toMatch(/Finish/);
    await m.move(['guess', 'Italy']);
    expect(await m.refused(['guess', 'italy'])).toMatch(/already/);
    await m.move(['hint']);
    expect((await m.view(0)).hint).toBe('Western Europe');
    await m.move(['guess', 'france']);
    await m.move(['next']);
    for (const n of ['Peru', 'Chile', 'Spain']) await m.move(['guess', n]);
    expect(m.state.done[1]).toMatchObject({ won: false, points: 0 });
    await m.move(['next']);
    await m.move(['pass']);
    await m.move(['next']);
    await m.move(['guess', 'Belgium']);
    await m.move(['next']);
    await m.move(['guess', 'Congo']);
    expect(m.result).toEqual({ winners: [0], label: 'Scored 240 points' });
    expect(await m.entries()).toMatchObject([{ board: 'today', value: 240 }]);
  });

  it('deals daily and practice flags', async () => {
    const a = await play(game, { day: '2027-02-01' });
    const b = await play(game, { day: '2027-02-01', seed: 'b' });
    expect(a.state.flags).toEqual(b.state.flags);
    const p = await play(game, { daily: false, settings: { continent: 'oceania' } });
    expect(p.state.flags.every((f) => f.continent === 'oceania')).toBe(true);
    await p.autoplay();
    expect(p.result?.label).toBe('Scored 500 points');
  });
});
