import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import {
  choices,
  GOAL,
  home,
  LIMIT,
  LOTUS,
  landing,
  OFF,
  opening,
  type Path,
  SQUARES,
  WATER,
} from './path';
import summary from './summary';

/** A path holding only the given pieces. */
function arrange(mine: number[], theirs: number[], done = [0, 0]): Path {
  const p = Array<number>(SQUARES + 2).fill(-1);
  for (const i of mine) p[i] = 0;
  for (const i of theirs) p[i] = 1;
  p[SQUARES] = done[0];
  p[SQUARES + 1] = done[1];
  return p;
}

async function arranged(path: Path, by: number, turn = 0) {
  const m = await play(game);
  Object.assign(m.state, {
    path,
    turn,
    dice: [1, 2, 3, 4].map((i) => (by <= 4 && i <= by ? 1 : 0)),
    passed: [],
  });
  m.match.turn = [turn];
  return m;
}

describe('swap ahead', () => {
  it('opens with a throw and refuses bad moves', async () => {
    const m = await play(game);
    expect(m.state.dice).toHaveLength(4);
    expect(opening().filter((x, i) => i < SQUARES && x === 0)).toHaveLength(4);
    expect(await m.refused(['roll'])).toMatch(/Play the dice/);
    expect(await m.refused(['move', OFF])).toMatch(/Pick/);
    expect(await m.refused(['move', 1])).toMatch(/no piece/);
    expect((await m.summary(summary))?.scores).toEqual([0, 0]);
  });

  it('moves five squares on a blank throw and passes the turn', async () => {
    const m = await arranged(arrange([0], [3]), 5);
    await m.move(['move', 0]);
    expect(m.state.path[5]).toBe(0);
    expect(m.state.turn).toBe(1);
  });

  it('swaps with a lone enemy and throws again', async () => {
    const m = await arranged(arrange([2], [5]), 3);
    await m.move(['move', 2]);
    expect(m.state.path[5]).toBe(0);
    expect(m.state.path[2]).toBe(1);
    expect(m.state.last?.hit).toBe(2);
    expect(m.state.turn).toBe(0);
  });

  it('protects pairs and never lands on its own', async () => {
    const p = arrange([2, 4], [5, 6]);
    expect(landing(p, 0, 2, 2)).toBe(-1);
    expect(choices(p, 0, 3)).toEqual([4]);
    const m = await arranged(p, 3);
    expect(await m.refused(['move', 2])).toMatch(/safe/);
  });

  it('sends a piece in the water back to the lotus', async () => {
    const m = await arranged(arrange([12], [LOTUS]), 2);
    await m.move(['move', 12]);
    expect(m.state.last).toMatchObject({ to: WATER, end: LOTUS - 1 });
    expect(m.state.path[LOTUS - 1]).toBe(0);
  });

  it('knocks an enemy past the water into it', async () => {
    const m = await arranged(arrange([13], [16]), 3);
    await m.move(['move', 13]);
    expect(m.state.path[16]).toBe(0);
    expect(m.state.path[13]).toBe(-1);
    expect(m.state.path[LOTUS]).toBe(1);
    expect(m.state.turn).toBe(0);
  });

  it('brings a piece home on any throw that reaches the finish', async () => {
    const m = await arranged(arrange([17, 3], [5]), 5);
    await m.move(['move', 17]);
    expect(home(m.state.path, 0)).toBe(1);
    expect(m.result).toBe(null);
  });

  it('ends with three pieces home', async () => {
    const m = await arranged(arrange([18, 3], [5], [GOAL - 1, 0]), 1);
    await m.move(['move', 18]);
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0 }]);
  });

  it('stops at the move limit', async () => {
    const m = await arranged(arrange([2], [5], [0, 1]), 1);
    m.state.moves = LIMIT - 1;
    await m.move(['move', 2]);
    expect(m.result).toEqual({ winners: [1] });
  });

  it('takes the winning move', async () => {
    const m = await arranged(arrange([17, 3], [5], [GOAL - 1, 0]), 2);
    expect(await m.bot(0, 'medium')).toEqual(['move', 17]);
    expect(await m.bot(0, 'hard')).toEqual(['move', 17]);
  });

  it('finishes games', async () => {
    const m = await play(game, { seats: ['easy', 'medium'] });
    await m.autoplay('medium');
    expect(m.result?.winners).toHaveLength(1);
  });
});
