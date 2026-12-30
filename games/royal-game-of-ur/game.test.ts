import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { advance, cellOf, choices, HOME, isRosette, landing, opening } from './track';

/** A side with pieces on the given squares and the rest waiting or home. */
function side(at: number[], home = 0) {
  const s = Array<number>(16).fill(0);
  for (const i of at) s[i] = 1;
  s[HOME] = home;
  s[0] = 7 - at.length - home;
  return s;
}

async function arranged(sides: number[][], roll: number, turn = 0) {
  const m = await play(game);
  Object.assign(m.state, {
    sides,
    turn,
    dice: [0, 1, 2, 3].map((i) => (i < roll ? 1 : 0)),
    passed: [],
  });
  m.match.turn = [turn];
  return m;
}

describe('royal game of ur', () => {
  it('lays out the path', () => {
    const path = Array.from({ length: 14 }, (_, i) => cellOf(i + 1));
    expect(path[0]).toEqual({ along: 3, lane: 0 });
    expect(path[3]).toEqual({ along: 0, lane: 0 });
    expect(path[4]).toEqual({ along: 0, lane: 1 });
    expect(path[7]).toEqual({ along: 3, lane: 1 });
    expect(path[12]).toEqual({ along: 7, lane: 0 });
    expect(path[13]).toEqual({ along: 6, lane: 0 });
    expect([4, 8, 14].every(isRosette)).toBe(true);
  });

  it('opens with a playable throw', async () => {
    for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
      const m = await play(game, { seed });
      expect(m.state.dice).toHaveLength(4);
      expect(m.state.dice.some((d) => d === 1)).toBe(true);
      expect(await m.refused(['roll'])).toMatch(/Play the dice/);
    }
  });

  it('blocks its own pieces and the safe rosette', () => {
    const sides = [side([2, 6]), side([8, 3])];
    expect(landing(sides, 0, 0, 2)).toBe(-1);
    expect(landing(sides, 0, 6, 2)).toBe(-1);
    expect(landing(sides, 0, 2, 1)).toBe(3);
    expect(choices(sides, 0, 0)).toEqual([]);
  });

  it('captures in the middle only', () => {
    const sides = [side([2, 7]), side([3, 9])];
    expect(advance(sides, 0, 2, 3)).toBe(false);
    expect(advance(sides, 0, 7, 9)).toBe(true);
    expect(sides[1][9]).toBe(0);
    expect(sides[1][0]).toBe(6);
  });

  it('needs an exact throw to finish', () => {
    const sides = [side([13], 6), side([])];
    expect(landing(sides, 0, 13, 3)).toBe(-1);
    expect(landing(sides, 0, 13, 2)).toBe(HOME);
  });

  it('throws again after a rosette', async () => {
    const m = await arranged(opening(), 4);
    await m.move(['move', 0]);
    expect(m.state.sides[0][4]).toBe(1);
    expect(m.state.passed[0]?.seat ?? m.state.turn).toBe(0);
  });

  it('passes the turn after an ordinary move', async () => {
    const m = await arranged(opening(), 2);
    expect(await m.refused(['move', 5])).toMatch(/no piece/);
    expect(await m.refused(['move', 15])).toMatch(/Pick/);
    await m.move(['move', 0]);
    expect(m.state.passed[0]?.seat ?? m.state.turn).toBe(1);
  });

  it('ends when the seventh piece is home', async () => {
    const m = await arranged([side([5], 3), side([14], 6)], 1, 1);
    await m.move(['move', 14]);
    expect(m.result).toEqual({ winners: [1] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 1 }]);
  });

  it('takes a winning move and a big capture', async () => {
    const m = await arranged([side([1, 13], 5), side([6])], 2);
    expect(await m.bot(0, 'hard')).toEqual(['move', 13]);
    const c = await arranged([side([9]), side([11])], 2);
    expect(await c.bot(0, 'medium')).toEqual(['move', 9]);
    expect(await c.bot(0, 'hard')).toEqual(['move', 9]);
  });

  it('finishes games', async () => {
    const m = await play(game, { seats: ['easy', 'medium'] });
    await m.autoplay('medium');
    expect(m.result?.winners).toHaveLength(1);
  });
});
