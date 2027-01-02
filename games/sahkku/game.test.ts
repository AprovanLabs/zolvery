import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { CASTLE, COURSE, EACH, KING, ROUTES, race, walk, X } from './race';
import summary from './summary';

/** Only the given soldiers remain, awake unless `asleep` names them. */
async function arranged(mine: number[], theirs: number[], dice: number[], asleep: number[] = []) {
  const m = await play(game);
  const fill = (l: number[]) => Array.from({ length: EACH }, (_, i) => l[i] ?? -2);
  Object.assign(m.state, {
    at: [...fill(mine), ...fill(theirs)],
    awake: Array.from({ length: 2 * EACH }, (_, i) => !asleep.includes(i)),
    turn: 0,
    dice,
    spent: [],
    passed: [],
  });
  m.match.turn = [0];
  return m;
}
/** The rival's step on the first player's step `k`. */
const foe = (k: number) => ROUTES[1].indexOf(ROUTES[0][k]);

describe('sahkku', () => {
  it('winds through three rows and then circles two', () => {
    expect(new Set(ROUTES[0]).size).toBe(27);
    expect(ROUTES[0][13]).toBe(CASTLE);
    expect(ROUTES[1][13]).toBe(CASTLE);
    expect(walk(0, 8, 2)).toEqual([17, 16]);
    expect(COURSE.try([26, ...Array(15).fill(-2)], 0, 2)?.to).toBe(10);
  });

  it('wakes a soldier only with an X', async () => {
    const m = await play(game);
    Object.assign(m.state, { turn: 0, dice: [X, 2], passed: [] });
    m.match.turn = [0];
    expect(race.moves(m.state)).toHaveLength(1);
    await m.move(['move', [7, X, 0]]);
    expect(m.state.awake[7]).toBe(true);
    expect(m.state.at[7]).toBe(8);
  });

  it('throws an X again', async () => {
    const m = await arranged([2], [2], [X, 3]);
    const before = m.state.throws;
    await m.move(['rethrow']);
    expect(m.state.throws).toBe(before + 1);
    expect(m.state.dice[1]).toBe(3);
    const n = await arranged([2], [2], [2, 3]);
    expect(await n.refused(['rethrow'])).toMatch(/Only an X/);
  });

  it('spends a 1 before an X that goes as far', async () => {
    const m = await arranged([2], [2], [X, 1]);
    expect(race.moves(m.state).map((x) => x.by)).toEqual([1]);
  });

  it('captures sleeping soldiers for good', async () => {
    const m = await arranged([20], [foe(22), 0], [2, 1], [8]);
    await m.move(['move', [0, 2, 0]]);
    expect(m.state.at[8]).toBe(-2);
    expect(race.scores(m.state)).toEqual([1, 1]);
  });

  it('recruits the king, who steps ahead and then moves', async () => {
    const m = await arranged([11], [0], [2, 3]);
    await m.move(['move', [0, 2, 0]]);
    expect([m.state.lord, m.state.king, m.state.royal]).toEqual([0, ROUTES[0][14], 1]);
    await m.move(['move', [KING, 3, 0]]);
    expect(m.state.king).toBe(ROUTES[0][17]);
  });

  it('captures with a pushed king', async () => {
    const m = await arranged([11], [foe(14), 0], [2, 3]);
    await m.move(['move', [0, 2, 0]]);
    expect(m.state.at[8]).toBe(-2);
  });

  it('loses the king to a rival', async () => {
    const m = await arranged([2], [foe(6)], [1, 1]);
    Object.assign(m.state, { lord: 0, king: ROUTES[0][5], turn: 1 });
    m.match.turn = [1];
    await m.move(['move', [8, 1, 0]]);
    expect([m.state.lord, m.state.king]).toEqual([1, ROUTES[0][4]]);
  });

  it('keeps soldiers off their own king', async () => {
    const m = await arranged([2, 20], [0], [2, 3]);
    Object.assign(m.state, { lord: 0, king: ROUTES[0][4] });
    expect(await m.refused(['move', [0, 2, 0]])).toMatch(/can't move/);
  });

  it('takes a capture', async () => {
    const m = await arranged([20, 3], [foe(22), 0], [2, 2]);
    expect(await m.bot(0, 'hard')).toEqual(['move', [0, 2, 0]]);
  });

  it('ends with the last capture', async () => {
    const m = await arranged([20], [foe(22)], [2, 3]);
    Object.assign(m.state, { lord: 1 });
    await m.move(['move', [0, 2, 0]]);
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0 }]);
    expect((await m.summary(summary))?.scores).toEqual([1, 0]);
  });

  it('finds a move in a crowded middle game', async () => {
    const m = await arranged([3, 6, 10, 12, 16, 19], [2, 5, 9, 11, 15, 18], [2, 3]);
    Object.assign(m.state, { lord: 0, king: ROUTES[0][21] });
    await m.move((await m.bot(0, 'hard'))!);
    expect(m.state.plies).toBe(1);
  });
});
