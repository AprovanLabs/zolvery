import { describe, expect, it } from 'vitest';
import { dayNumber, type Entry, encodeDrawing, inkGap } from 'zolvery';
import { checkEntry, entryProblem, playsLocally } from 'zolvery/runtime';
import { gameData, play } from 'zolvery/test';
import { game } from './game';
import { type Day, entryOf, packLine, problem, REACH, readDay, SIDE, type Tack } from './twine';

const TACKS: Tack[] = [
  [60, 60],
  [260, 80],
  [160, 260],
];
const DAY = { subject: 'Kite', tacks: TACKS, examples: [packLine([60, 60, 260, 80, 160, 260])] };
const GOOD = packLine([40, 50, 60, 62, 258, 84, 160, 255, 100, 200]);

describe('days', () => {
  it('gives every subject three spread tacks and eight examples', async () => {
    const days = Object.values(gameData<Day>());
    const m = await play(game);
    expect(m.manifest.daily).toMatchObject({ attempts: 1, distinct: days.length });
    expect(new Set(days.map((d) => d.subject)).size).toBe(days.length);
    for (const d of days) {
      expect(readDay(d), d.subject).toEqual(d);
      expect(new Set(d.examples).size, d.subject).toBe(8);
      for (const e of d.examples)
        expect(entryProblem(checkEntry(entryOf(e, d), 'pick')), d.subject).toBeNull();
      for (const [i, [x, y]] of d.tacks.entries()) {
        expect(Math.min(x, y, SIDE - x, SIDE - y), d.subject).toBeGreaterThanOrEqual(40);
        const [u, v] = d.tacks[(i + 1) % 3];
        expect(Math.hypot(x - u, y - v), d.subject).toBeGreaterThan(100);
        for (const e of d.examples) expect(inkGap(e, x, y), d.subject).toBeLessThan(REACH / 2);
      }
    }
  });

  it('refuses broken content', () => {
    expect(readDay({ subject: ' Kite ', tacks: TACKS })).toEqual({ ...DAY, examples: [] });
    expect(() => readDay(null)).toThrow(/subject/);
    expect(() => readDay({ subject: '', tacks: TACKS })).toThrow(/subject/);
    expect(() => readDay({ subject: 'Kite', tacks: TACKS.slice(1) })).toThrow(/tacks/);
    expect(() => readDay({ subject: 'Kite', tacks: [[0, 0], ...TACKS.slice(1)] })).toThrow(/tacks/);
    expect(() => readDay({ ...DAY, examples: [packLine([0, 0, 10, 10])] })).toThrow(/Example 1/);
  });
});

describe('lines', () => {
  it('must be one line through every tack', () => {
    expect(problem(GOOD, TACKS)).toBeNull();
    expect(problem(packLine([60, 60 + REACH, 260, 80, 160, 260]), TACKS)).toBeNull();
    expect(problem(packLine([60, 60 + REACH + 1, 260, 80, 160, 260]), TACKS)).toMatch(/one tack/);
    expect(problem(packLine([60, 60, 100, 100]), TACKS)).toMatch(/2 tacks/);
    expect(problem(packLine([]), TACKS)).toMatch(/first/);
    expect(problem(42, TACKS)).toMatch(/one line/);
    const two = [{ points: [60, 60, 260, 80] }, { points: [260, 80, 160, 260] }];
    expect(problem(encodeDrawing({ width: 320, height: 320, strokes: two }), TACKS)).toMatch(
      /one line/,
    );
    const wide = encodeDrawing({ width: 400, height: 320, strokes: [two[0]] });
    expect(problem(wide, TACKS)).toMatch(/shape/);
    const close: Tack[] = [
      [100, 100],
      [120, 100],
      [110, 120],
    ];
    expect(problem(packLine(close.flat()), close)).toMatch(/short/);
  });
});

describe('twine and tacks', () => {
  it('enters one drawing a day with the examples', async () => {
    const day = '2026-12-31';
    const all = Object.values(gameData<Day>());
    const today = all[dayNumber(day) % all.length];
    const m = await play(game, { day });
    const other = await play(game, { day, player: 'b' });
    expect(playsLocally(m.manifest)).toBe(true);
    expect(await m.view(0)).toEqual({ ...today, line: null, examples: [] });
    expect(await other.view(0)).toEqual(await m.view(0));
    expect(m.manifest.boards[0]).toMatchObject({
      period: 'day',
      votes: { style: 'pick', batch: 2, entrantsOnly: true },
    });

    expect(await m.refused(['submit', 'nope'])).toMatch(/one line/);
    expect(await m.refused(['submit', today.examples[0]])).toMatch(/examples/);
    await m.move(['submit', packLine(today.tacks.flat())]);
    expect(m.result).toEqual({ winners: [0], label: 'Drawing submitted' });
    expect((await m.view(0)).examples).toEqual([]);
    const [e] = (await m.entries()) as any[];
    expect(e.prompt).toBe(today.subject);
    expect(e.examples).toHaveLength(8);
    for (const x of [e.entry, ...e.examples] as Entry[]) {
      expect(x.scene!.shapes[0]).toHaveProperty('drawing');
      expect(x.scene!.shapes[0]).toHaveProperty('trace', [0, x.scene!.time]);
      expect(JSON.stringify(x).length).toBeLessThan(4000);
    }
  });

  it('lets the bot finish on any layout', async () => {
    for (let i = 0; i < 12; i++) {
      const m = await play(game, { day: `2027-03-${String(i + 10)}`, seed: `s${i}` });
      await m.autoplay();
      expect(await m.entries()).toHaveLength(1);
    }
    const close = [
      [100, 100],
      [110, 100],
      [105, 110],
    ];
    const m = await play(game, { content: { subject: 'Dot', tacks: close } });
    await m.autoplay();
    expect(m.result).not.toBeNull();
  });

  it('keeps practice off the board and shows examples after', async () => {
    const seen = new Set<string>();
    for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
      const p = await play(game, { seed, daily: false });
      seen.add(p.state.subject);
      expect((await p.view(0)).examples).toEqual([]);
      await p.autoplay();
      expect(p.result?.label).toBe('Practice drawing finished');
      expect((await p.view(0)).examples).toHaveLength(8);
      expect(await p.entries()).toEqual([]);
    }
    expect(seen.size).toBeGreaterThan(1);
  });
});
