import { describe, expect, it } from 'vitest';
import { gameData, play } from 'zolvery/test';
import { game, PER_FILE, TRIES } from './game';
import { guestOf, misplaced, parse } from './seating';

const PLAN = 'sun: sunflower, sunset; dog: hot dog, doghouse; tea: teacup, green tea';
const RIGHT = [
  ['flower', 'set'],
  ['hot', 'house'],
  ['cup', 'green'],
];
const SWAP = [['hot', 'set'], ['flower', 'house'], RIGHT[2]];
const OTHER = [RIGHT[0], ['cup', 'house'], ['hot', 'green']];

const bank = (level: string) => {
  const all = gameData<string[]>();
  const out: string[] = [];
  for (let i = 0; all[`${level}/${i}`]; i++) {
    expect(all[`${level}/${i}`]).toHaveLength(PER_FILE);
    out.push(...all[`${level}/${i}`]);
  }
  return out;
};

describe('table for three', () => {
  it('keeps a bank of seating plans', () => {
    const medium = bank('medium');
    expect(medium).toHaveLength(400);
    for (let i = 0; i < 400; i += 20) expect(parse(medium[i])[0].guests).toHaveLength(3);
    expect(parse(bank('hard')[0])[0].guests).toHaveLength(4);
  });

  it('loads one file of the chosen level', async () => {
    const m = await play(game, { daily: false, settings: { level: 'hard' } });
    expect(m.match.content).toHaveLength(PER_FILE);
    expect(bank('hard')).toContain((m.match.content as string[])[0]);
    expect(m.state.level).toBe('hard');
  });

  it('reads phrases and counts misplaced guests', () => {
    expect(guestOf('sun', 'sunset')).toBe('set');
    expect(guestOf('dog', 'hot dog')).toBe('hot');
    expect(guestOf('cake', 'cupcake')).toBe('cup');
    expect(guestOf('sun', 'moonlight')).toBe('');
    expect(misplaced(parse(PLAN), SWAP)).toBe(2);
    expect(() => parse('sun: sunset')).toThrow(/three tables/);
    expect(() => parse(PLAN.replace('sunset', 'moonlight'))).toThrow(/join it/);
    expect(() => parse(PLAN.replace(', sunset', ''))).toThrow(/same number/);
    expect(() => parse(PLAN.replace('teacup', 'tea set'))).toThrow(/once/);
  });

  it('shares one daily plan and hides the answer', async () => {
    const a = await play(game, { daily: true, day: '2026-12-30' });
    const b = await play(game, { daily: true, day: '2026-12-30', seed: 'x' });
    const c = await play(game, { daily: true, day: '2026-12-31' });
    expect(a.state.tables).toEqual(b.state.tables);
    expect(c.state.tables).not.toEqual(a.state.tables);
    const v = await a.view(0);
    expect(v).toMatchObject({ phrases: null, level: null });
    expect(v).not.toHaveProperty('tables');
  });

  it('refuses bad seatings', async () => {
    const m = await play(game, { content: PLAN });
    expect(await m.refused(['seat', [RIGHT[0]]])).toMatch(/2 guests/);
    expect(await m.refused(['seat', [RIGHT[0], RIGHT[0], RIGHT[2]]])).toMatch(/once/);
    await m.move(['seat', SWAP]);
    expect(m.state).toMatchObject({ off: 2, sure: [] });
    expect(await m.refused(['seat', SWAP])).toMatch(/Move some/);
    await m.move(['seat', OTHER]);
    expect(m.state.sure).toEqual(['flower', 'set', 'house', 'green']);
    expect(await m.refused(['seat', SWAP])).toMatch(/confirmed/);
  });

  it('ranks a seating and reveals a lost one', async () => {
    const m = await play(game, { content: PLAN, daily: true });
    await m.move(['seat', SWAP]);
    await m.move(['seat', RIGHT]);
    expect(m.result).toEqual({ winners: [0], label: 'Seated in 2 tries' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
    expect((await m.view(0)).phrases?.[0]).toEqual(['sunflower', 'sunset']);

    const lost = await play(game, { content: PLAN, daily: true });
    const wrong = [
      'hot house cup green flower set',
      'cup green flower set hot house',
      'hot cup set green flower house',
      'house green flower cup set hot',
    ];
    expect(wrong).toHaveLength(TRIES);
    for (const w of wrong) {
      const r = w.split(' ');
      await lost.move(['seat', [r.slice(0, 2), r.slice(2, 4), r.slice(4)]]);
    }
    expect(lost.result).toEqual({ winners: [], label: 'Out of tries' });
    expect((await lost.view(0)).phrases).toHaveLength(3);
    expect(await lost.entries()).toHaveLength(0);
  });

  it('lets a bot finish', async () => {
    const m = await play(game, { daily: false });
    await m.autoplay();
    expect(m.result?.winners).toEqual([0]);
  });
});
