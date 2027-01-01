import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import {
  choices,
  type Field,
  free,
  HOME,
  held,
  indexOf,
  LIMIT,
  landing,
  OFF,
  opening,
} from './road';
import summary from './summary';

/** Puts a stack `at` spaces along its owner's way. */
function put(f: Field, seat: number, at: number, foes = 0, friends = 0) {
  f.road[indexOf(seat, at)] = { seat, foes, friends };
  f.home[seat] -= 1 + friends;
  f.home[1 - seat] -= foes;
  return f;
}

async function arranged(f: Field, by: number, turn = 0) {
  const m = await play(game);
  Object.assign(m.state, {
    ...f,
    turn,
    dice: [1, 2, 3, 4].map((i) => (by <= 4 && i <= by ? 1 : 0)),
    passed: [],
  });
  m.match.turn = [turn];
  return m;
}

describe('bul', () => {
  it('opens with a throw and refuses bad moves', async () => {
    const m = await play(game);
    expect(m.state.dice).toHaveLength(4);
    expect(await m.refused(['roll'])).toMatch(/Play the dice/);
    expect(await m.refused(['move', 11])).toMatch(/Pick/);
    expect(await m.refused(['move', 3])).toMatch(/no piece/);
    expect((await m.summary(summary))?.scores).toEqual([5, 5]);
  });

  it('walks five spaces on a blank throw, from either end', async () => {
    const m = await arranged(opening(), 5, 1);
    await m.move(['move', HOME]);
    expect(m.state.road[5]?.seat).toBe(1);
    expect(m.state.turn).toBe(0);
  });

  it('never lands on its own piece', () => {
    const f = put(opening(), 0, 2);
    expect(landing(f, 0, HOME, 2)).toBe(-1);
    expect(choices(f, 0, 2)).toEqual([2]);
  });

  it('captures a whole stack and rescues its own', async () => {
    const m = await arranged(put(opening(), 1, 8, 2, 1), 3);
    await m.move(['move', HOME]);
    expect(m.state.road[2]).toEqual({ seat: 0, foes: 2, friends: 2 });
    expect(m.state.last).toMatchObject({ foes: 2, friends: 2 });
    expect(free(m.state, 1)).toBe(3);
    expect(held(m.state, 1)).toBe(2);
  });

  it('leaves the road on any throw that reaches the end', async () => {
    const m = await arranged(put(opening(), 0, 9, 2, 1), 4);
    await m.move(['move', 9]);
    expect(m.state.last?.to).toBe(OFF);
    expect(m.state.home).toEqual([5, 3]);
    expect(m.state.taken).toEqual([2, 0]);
  });

  it('ends when one side has no free piece', async () => {
    const f = put(opening(), 1, 9, 0, 4);
    const m = await arranged(f, 2);
    await m.move(['move', HOME]);
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0 }]);
  });

  it('stops at the move limit', async () => {
    const m = await arranged(put(opening(), 1, 3, 1), 1);
    m.state.moves = LIMIT - 1;
    await m.move(['move', HOME]);
    expect(m.result).toEqual({ winners: [1] });
  });

  it('takes the winning capture', async () => {
    const f = put(put(opening(), 0, 5), 1, 9, 0, 4);
    const m = await arranged(f, 2);
    expect(await m.bot(0, 'medium')).toEqual(['move', HOME]);
    expect(await m.bot(0, 'hard')).toEqual(['move', HOME]);
  });

  it('finishes games', async () => {
    const m = await play(game, { seats: ['easy', 'medium'] });
    await m.autoplay('medium');
    expect(m.result?.winners).toHaveLength(1);
  });
});
