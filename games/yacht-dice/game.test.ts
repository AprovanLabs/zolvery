import { describe, expect, it } from 'vitest';
import { chance, isDaily, playsLocally } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { choose } from './bot';
import { game } from './game';
import { CATEGORIES, categoryIndex, emptySheet, scores, total } from './sheet';

const of = (id: string, hand: string) => scores([...hand].map(Number))[categoryIndex(id)];

describe('yacht dice scoring', () => {
  it.each([
    ['ones', '11346', 2],
    ['sixes', '66661', 24],
    ['pair', '33551', 10],
    ['pair', '44412', 8],
    ['pair', '12345', 0],
    ['twoPairs', '33551', 16],
    ['twoPairs', '44422', 12],
    ['twoPairs', '44441', 0],
    ['threeKind', '55552', 15],
    ['fourKind', '55522', 0],
    ['fourKind', '33333', 12],
    ['smallStraight', '53124', 15],
    ['smallStraight', '23456', 0],
    ['largeStraight', '65432', 20],
    ['largeStraight', '22345', 0],
    ['fullHouse', '22333', 13],
    ['fullHouse', '44444', 0],
    ['chance', '12346', 16],
    ['fiveKind', '22222', 50],
    ['fiveKind', '22223', 0],
  ])('%s with %s is %i', (id, hand, points) => {
    expect(of(id, hand)).toBe(points);
  });

  it('adds the bonus at 63', () => {
    const sheet = emptySheet();
    [3, 6, 9, 12, 15, 17].forEach((v, i) => {
      sheet[i] = v;
    });
    expect(total(sheet)).toBe(62);
    sheet[5] = 18;
    expect(total(sheet)).toBe(113);
  });
});

describe('yacht dice', () => {
  it('enforces the turn', async () => {
    const m = await play(game, { seats: 2 });
    expect(await m.refused(['score', 'chance'])).toMatch(/Roll first/);
    expect(await m.refused(['roll', [0]])).toMatch(/before keeping/);
    expect(await m.refused(['roll', 'x'])).toMatch(/keep/);
    expect(await m.refused(['roll', []], 1)).toMatch(/turn/);
    await m.move(['roll', []]);
    const first = m.state.dice;
    expect(await m.refused(['roll', [5]])).toMatch(/no such die/);
    expect(await m.refused(['roll', [0, 1, 2, 3, 4]])).toMatch(/Let go/);
    await m.move(['roll', [0, 2]]);
    expect([m.state.dice[0], m.state.dice[2]]).toEqual([first[0], first[2]]);
    await m.move(['roll', []]);
    expect(await m.refused(['roll', []])).toMatch(/No rolls/);
    expect(await m.refused(['score', 'nope'])).toMatch(/no such box/);
    await m.move(['score', 'chance']);
    expect(m.turn).toEqual([1]);
    expect(m.state).toMatchObject({ dice: [], rolls: 0, last: { seat: 0, category: 13 } });
    await m.move(['roll', []]);
    await m.move(['score', 'chance']);
    await m.move(['roll', []]);
    expect(await m.refused(['score', 'chance'])).toMatch(/already filled/);
  });

  it('deals the same dice whatever was kept or skipped', async () => {
    const a = await play(game, { seed: 'day' });
    const b = await play(game, { seed: 'day' });
    await a.move(['roll', []]);
    await a.move(['roll', [1, 3]]);
    await a.move(['roll', [0]]);
    await b.move(['roll', []]);
    await a.move(['score', 'ones']);
    await b.move(['score', 'chance']);
    await a.move(['roll', []]);
    await b.move(['roll', []]);
    expect(a.state.dice).toEqual(b.state.dice);
  });

  it('feeds each board the right matches', async () => {
    const daily = await play(game, { daily: true });
    expect(playsLocally(daily.manifest)).toBe(true);
    expect(isDaily(daily.manifest, { seats: daily.match.seats })).toBe(true);
    await daily.autoplay();
    const points = total(daily.state.sheets[0]);
    expect(daily.result).toEqual({ winners: [0], label: `Scored ${points} points` });
    expect(await daily.entries()).toMatchObject([
      { board: 'today', value: points },
      { board: 'best', value: points },
    ]);

    const solo = await play(game, { daily: false });
    await solo.autoplay();
    expect((await solo.entries()).map((e) => e.board)).toEqual(['best']);

    const duel = await play(game, { seats: 2 });
    await duel.autoplay();
    expect((await duel.entries()).map((e) => e.board)).toEqual(['best', 'best', 'wins']);
  });

  it('names every seat that shares the top total', () => {
    const full = CATEGORIES.map(() => 0);
    const end = game.end!({
      sheets: [full, full],
      turn: 1,
      dice: [],
      kept: [],
      rolls: 0,
      last: null,
    });
    expect(end).toEqual({ winners: [0, 1] });
  });

  it('plays sensibly at every strength', async () => {
    const random = chance('ab'.repeat(32));
    for (const level of ['easy', 'medium', 'hard'] as const) {
      expect(choose([4, 4, 4, 4, 4], 1, emptySheet(), level, random)).toEqual({ score: 14 });
      const m = await play(game, { seats: [null, level] });
      await m.autoplay(level);
      expect(m.result).not.toBeNull();
    }
    expect(choose([6, 1, 6, 2, 6], 2, emptySheet(), 'hard', random)).toEqual({
      keep: [0, 2, 4],
    });
  });
});
