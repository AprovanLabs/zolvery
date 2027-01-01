import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import summary from './summary';
import { CENTER, GATE, HOME, landing, ODDS, route, spotOf, stepsOf } from './track';

const sticks = (steps: number) => [0, 1, 2, 3].map((i) => (steps < 5 && i < steps ? 1 : 0));

/** Three pieces a side, with the given ones on the board and the rest waiting. */
async function arranged(at: number[][], steps: number, home: number[] = []) {
  const m = await play(game, { seats: at.length });
  const sides = at.map((list, seat) => {
    const side = Array<number>(HOME + 1).fill(0);
    for (const i of list) side[i]++;
    side[HOME] = home[seat] ?? 0;
    side[0] = 3 - list.length - side[HOME];
    return side;
  });
  Object.assign(m.state, { sides, turn: 0, dice: sticks(steps), last: null });
  m.match.turn = [0];
  return m;
}

describe('yut nori', () => {
  it('counts flat sticks, and five for none', () => {
    expect([1, 2, 3, 4, 5].map((n) => stepsOf(sticks(n)))).toEqual([1, 2, 3, 4, 5]);
    expect(ODDS.reduce((a, o) => a + o.p, 0)).toBeCloseTo(1);
  });

  it('lays out 29 separate stations', () => {
    const spots = new Set<string>();
    for (let at = 1; at < HOME; at++) spots.add(spotOf(at).join());
    expect(spots.size).toBe(29);
    expect(spotOf(GATE)).toEqual([5, 5]);
    expect(spotOf(CENTER)).toEqual([2.5, 2.5]);
  });

  it('takes shortcuts only after stopping', () => {
    expect(route(3, 4)).toEqual([4, 5, 6, 7]);
    expect(route(5, 5)).toEqual([21, 22, CENTER, 24, 25]);
    expect(landing(22, 4)).toBe(15);
    expect(route(10, 4)).toEqual([26, 27, CENTER, 28]);
    expect(route(CENTER, 4)).toEqual([28, 29, GATE, HOME]);
    expect(landing(18, 2)).toBe(GATE);
    expect(landing(GATE, 5)).toBe(HOME);
  });

  it('stacks its own pieces and moves them together', async () => {
    const m = await arranged([[4, 2], []], 2);
    await m.move(['move', 2]);
    expect(m.state.sides[0][4]).toBe(2);
    expect(m.state.turn).toBe(1);
    Object.assign(m.state, { turn: 0, dice: sticks(3) });
    m.match.turn = [0];
    await m.move(['move', 4]);
    expect(m.state.sides[0][7]).toBe(2);
  });

  it('captures a whole stack and throws again', async () => {
    const m = await arranged([[6], [], [8, 8]], 2);
    await m.move(['move', 6]);
    expect(m.state.sides[2][0]).toBe(3);
    expect(m.state.last).toMatchObject({ hit: 2, taken: 2 });
    expect(m.state.turn).toBe(0);
  });

  it('throws again after yut and mo', async () => {
    for (const n of [4, 5]) {
      const m = await arranged([[], []], n);
      await m.move(['move', 0]);
      expect(m.state.turn).toBe(0);
    }
  });

  it('refuses bad moves', async () => {
    const m = await arranged([[], [3]], 2);
    expect(await m.refused(['move', 3])).toMatch(/no piece/);
    expect(await m.refused(['move', HOME])).toMatch(/Pick/);
    expect(await m.refused(['roll'])).toMatch(/Play the dice/);
  });

  it('ends when the last piece is home', async () => {
    const m = await arranged([[19], []], 3, [2, 0]);
    expect(await m.bot(0, 'hard')).toEqual(['move', 19]);
    await m.move(['move', 19]);
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0 }]);
    expect((await m.summary(summary))?.scores).toEqual([3, 0]);
  });

  it('takes a big capture', async () => {
    const m = await arranged([[14], [17, 17]], 3);
    expect(await m.bot(0, 'medium')).toEqual(['move', 14]);
    expect(await m.bot(0, 'hard')).toEqual(['move', 14]);
  });

  it('finds a move on a crowded board for four', async () => {
    const m = await play(game, { seats: 4, settings: { pieces: '4' } });
    const at = [
      [2, 6, 12],
      [3, 8, 14],
      [4, 11, 21],
      [7, 16, 26],
    ];
    m.state.sides.forEach((side, seat) => {
      for (const i of at[seat]) side[i] = 1;
      side[0] = 1;
    });
    Object.assign(m.state, { turn: 0, dice: sticks(2) });
    m.match.turn = [0];
    await m.move((await m.bot(0, 'hard'))!);
    expect(m.state.last?.seat).toBe(0);
  });

  it('finishes games for two and four', async () => {
    for (const seats of [2, 4]) {
      const m = await play(game, { seats, settings: { pieces: '2' } });
      expect(m.state.sides).toHaveLength(seats);
      await m.autoplay('easy');
      expect(m.result?.winners).toHaveLength(1);
    }
  });
});
