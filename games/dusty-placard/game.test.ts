import { describe, expect, it } from 'vitest';
import { checkEntry, playsLocally } from 'zolvery/runtime';
import { gameData, play } from 'zolvery/test';
import { game, OBJECTS } from './game';
import { advice, type Exhibit, giveaway, labelProblem, readExhibit, tidy } from './label';

const STAPLER: Exhibit = {
  name: 'Stapler',
  also: ['staple'],
  scene: {
    width: 360,
    height: 270,
    accent: 'clay',
    shapes: [{ rect: [80, 120, 200, 60, 12], fill: 'accent', line: 'ink' }],
  },
  examples: [
    'Ceremonial jaw for binding oaths.',
    'Pet crocodile kept by ancient clerks.',
    'Nutcracker for extremely flat nuts.',
    'Throne of a very small king.',
  ],
};
const content = STAPLER as any;
const MINE = 'Hinged idol that bites only the unworthy';
const many = (n: number) => Array.from({ length: n }, () => 'old').join(' ');

describe('labels', () => {
  it('takes 3 to 15 words of plain text', () => {
    expect(labelProblem(many(3), 'Stapler')).toBeNull();
    expect(labelProblem(many(15), 'Stapler')).toBeNull();
    expect(labelProblem(many(17), 'Stapler')).toMatch(/15 words/);
    expect(labelProblem('old relic', 'Stapler')).toMatch(/at least 3/);
    expect(labelProblem('', 'Stapler')).toMatch(/Write your label/);
    expect(labelProblem(42, 'Stapler')).toMatch(/Write your label/);
    expect(labelProblem('see www.example.com now', 'Stapler')).toMatch(/links/);
    expect(labelProblem('the ice cream cone', 'Ice cream cone')).toMatch(/curator/);
    expect(tidy('  old   relic here ')).toBe('Old relic here');
  });

  it('notices the real name', () => {
    expect(giveaway('Used for staples, surely', 'Stapler', ['staple'])).toBe('staple');
    expect(giveaway('A stapler of kings', 'Stapler', [])).toBe('stapler');
    expect(giveaway('Royal tea pot', 'Teapot', [])).toBe('teapot');
    expect(giveaway('A keyboard for monks', 'Key', [])).toBeNull();
    expect(advice('', 'Stapler', []).text).toMatch(/baffled curator/);
    expect(advice('A stapler', 'Stapler', [])).toMatchObject({ tone: 'hold' });
    expect(advice(many(17), 'Stapler', [])).toMatchObject({ text: 'Trim 2 words', tone: 'bad' });
    expect(advice('Royal', 'Stapler', []).text).toBe('2 words more to go.');
    expect(advice(many(13), 'Stapler', []).text).toBe('Room for 2 words more.');
    expect(advice('This is a hat for kings', 'Stapler', []).text).toMatch(/museum/);
    expect(advice(MINE, 'Stapler', []).text).toMatch(/Ready to hang/);
  });

  it('refuses malformed content', () => {
    expect(readExhibit(STAPLER)).toEqual(STAPLER);
    expect(() => readExhibit(null)).toThrow(/Content/);
    expect(() => readExhibit({ name: 'X' })).toThrow(/scene/);
    expect(() => readExhibit({ ...STAPLER, also: 'x' })).toThrow(/also/);
    expect(() => readExhibit({ ...STAPLER, examples: ['no'] })).toThrow(/Example 1/);
  });
});

describe('objects', () => {
  it('has a drawable scene and four examples for each', () => {
    const all = Object.values(gameData<Exhibit>());
    expect(all).toHaveLength(OBJECTS);
    expect(new Set(all.map((e) => e.name)).size).toBe(OBJECTS);
    for (const e of all) {
      expect(readExhibit(e)).toEqual(e);
      expect(e.examples.length).toBeGreaterThanOrEqual(4);
      checkEntry({ title: e.name, scene: e.scene });
      for (const x of e.examples) expect([x, giveaway(x, e.name, e.also)]).toEqual([x, null]);
    }
  });
});

describe('dusty placard', () => {
  it('enters one label a day', async () => {
    const m = await play(game, { content, daily: true });
    expect(playsLocally(m.manifest)).toBe(true);
    expect(m.manifest.boards[0]).toMatchObject({
      period: 'day',
      votes: { style: 'pick', batch: 3 },
    });
    expect((await m.view(0)).examples).toEqual([]);
    expect(await m.refused(['submit', 'too short'])).toMatch(/at least 3/);
    expect(await m.refused(['submit', 'ceremonial jaw for binding oaths'])).toMatch(/own labels/);
    await m.move(['submit', `  ${MINE.toLowerCase()} `]);
    expect(m.result).toEqual({ winners: [0], label: 'Label hung' });
    expect((await m.view(0)).examples).toEqual([]);
    expect(await m.refused(['submit', MINE])).toBeTruthy();
    expect(await m.entries()).toEqual([
      {
        board: 'today',
        seat: 0,
        kind: 'votes',
        entry: MINE,
        examples: STAPLER.examples,
        prompt: { title: 'Stapler', scene: STAPLER.scene },
      },
    ]);
  });

  it('shares the object and varies the ideas', async () => {
    const a = await play(game, { day: '2027-01-01', player: 'a' });
    const b = await play(game, { day: '2027-01-01', player: 'b' });
    const c = await play(game, { day: '2027-01-02' });
    expect(a.state.name).toBe('Stapler');
    expect(b.state.name).toBe(a.state.name);
    expect(b.state.angles).not.toEqual(a.state.angles);
    expect(c.state.name).not.toBe(a.state.name);
    await a.autoplay();
    expect((await a.entries())[0]).toMatchObject({ prompt: { title: 'Stapler' } });
  });

  it('keeps practice off the board and shows examples after', async () => {
    const m = await play(game, { content, daily: false });
    expect((await m.view(0)).examples).toEqual([]);
    await m.autoplay();
    expect(m.result?.label).toBe('Practice label hung');
    expect((await m.view(0)).examples).toHaveLength(3);
    expect(await m.entries()).toEqual([]);
  });

  it('refuses bad content at setup', async () => {
    await expect(play(game, { content: { name: 'Nothing' } })).rejects.toThrow(/scene/);
  });
});
