import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { BAR, legal, OFF, opening, pips, routes, see, store, turnsFor, worth } from './board';
import { game } from './game';
import { mayDouble } from './match';

/** A side from `{ point: count }`, with the rest borne off. */
function side(at: Record<number, number>, off = true) {
  const s = Array<number>(26).fill(0);
  let n = 0;
  for (const k of Object.keys(at)) {
    s[Number(k)] = at[Number(k)];
    n += at[Number(k)];
  }
  if (off) s[OFF] = 15 - n;
  return s;
}

async function arranged(sides: number[][], dice: number[], length = '1', turn = 0) {
  const m = await play(game, { settings: { length } });
  Object.assign(m.state, { sides, dice, turn, first: null, passed: [] });
  m.match.turn = [turn];
  return m;
}

const far = side({ 1: 2 });

describe('backgammon moves', () => {
  it('starts 167 pips from home', () => {
    expect(pips(opening())).toBe(167);
    const sides = [opening(), opening()];
    expect(store(see(sides, 1), 1, sides)).toEqual(sides);
  });

  it('blocks points held by two', () => {
    const pos = see([opening(), opening()], 0);
    const hops = legal(pos, [5, 1]).map((h) => h.join('/'));
    expect(hops).toContain('13/8/5');
    expect(hops).not.toContain('24/19/5');
  });

  it('enters from the bar first', () => {
    const pos = see([side({ [BAR]: 1, 13: 2 }), side({ 3: 2, 5: 2 })], 0);
    expect(legal(pos, [3, 5])).toEqual([]);
    const open = see([side({ [BAR]: 1, 13: 2 }), side({ 2: 2 })], 0);
    expect(legal(open, [3, 5]).every(([f]) => f === BAR)).toBe(true);
  });

  it('requires both dice when possible', () => {
    // Point 19 is blocked, so the 6 must come first.
    const pos = see([side({ 20: 1 }), side({ 6: 2 })], 0);
    expect(legal(pos, [1, 6])).toEqual([[20, 14, 6]]);
    expect(turnsFor(pos, [1, 6]).map((t) => t.steps)).toEqual([
      [
        [20, 14, 6],
        [14, 13, 1],
      ],
    ]);
  });

  it('requires the higher die when only one can be played', () => {
    const pos = see([side({ 20: 1 }), side({ 12: 2 })], 0);
    expect(legal(pos, [2, 5])).toEqual([[20, 15, 5]]);
    expect(turnsFor(pos, [2, 5]).map((t) => t.steps)).toEqual([[[20, 15, 5]]]);
    expect(turnsFor(pos, [5, 2]).map((t) => t.steps)).toEqual([[[20, 15, 5]]]);
  });

  it('bears off by the book', () => {
    const out = see([side({ 7: 1, 3: 1 }), far], 0);
    expect(legal(out, [3]).some(([, t]) => t === OFF)).toBe(false);
    const home = see([side({ 5: 1, 3: 1 }), far], 0);
    expect(legal(home, [6])).toEqual([[5, 0, 6]]);
    expect(legal(home, [4])).toEqual([[5, 1, 4]]);
    expect(legal(home, [3])).toEqual([
      [5, 2, 3],
      [3, 0, 3],
    ]);
  });

  it('plays doubles four times', () => {
    const pos = see([opening(), opening()], 0);
    expect(turnsFor(pos, [2, 2, 2, 2]).every((t) => t.steps.length === 4)).toBe(true);
    expect(routes(pos, [3, 1]).some((r) => r.from === 8 && r.to === 4)).toBe(true);
  });

  it('scores gammons and backgammons', () => {
    expect(worth(side({ 3: 2 }))).toBe(1);
    expect(worth(side({ 3: 15 }, false))).toBe(2);
    expect(worth(side({ 3: 14, 20: 1 }, false))).toBe(3);
    expect(worth(side({ 3: 14, [BAR]: 1 }, false))).toBe(3);
  });
});

describe('backgammon', () => {
  it('opens with the higher die', async () => {
    const m = await play(game);
    const [a, b] = m.state.first!;
    expect(a).not.toBe(b);
    expect(m.turn).toEqual([a > b ? 0 : 1]);
    expect(m.state.dice).toEqual([a, b]);
  });

  it('hits and refuses partial or illegal turns', async () => {
    const m = await arranged([side({ 13: 2, 8: 2 }), side({ 15: 1, 6: 2 })], [3, 1]);
    expect(await m.refused(['play', [[13, 3]]])).toMatch(/as many/);
    expect(await m.refused(['play', [[12, 3]]])).toMatch(/allowed/);
    expect(await m.refused(['play', 'x'])).toMatch(/Move/);
    await m.move([
      'play',
      [
        [13, 3],
        [8, 1],
      ],
    ]);
    expect(m.state.sides[1][BAR]).toBe(1);
    expect(m.state.last?.hit).toBe(true);
    expect(m.state.turn).toBe(1);
  });

  it('passes a turn with no move', async () => {
    const shut = side({ 1: 3, 2: 3, 3: 3, 4: 2, 5: 2, 6: 2 });
    const n = await arranged([shut, side({ [BAR]: 1, 10: 2 })], [2, 1]);
    await n.move([
      'play',
      [
        [3, 2],
        [2, 1],
      ],
    ]);
    expect(n.state.turn).toBe(0);
    expect(n.state.passed[0].seat).toBe(1);
  });

  it('ends on the last checker', async () => {
    const m = await arranged([side({ 2: 1 }), side({ 4: 15 }, false)], [4, 2]);
    await m.move(['play', [[2, 4]]]);
    expect(m.result).toEqual({ winners: [0] });
    expect(m.state.won?.kind).toBe(2);
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0 }]);
  });

  it('plays a match with the cube and the Crawford rule', async () => {
    const m = await arranged([side({ 2: 1 }), far], [4, 2], '5');
    await m.move(['play', [[2, 4]]]);
    expect(m.state.score).toEqual([1, 0]);
    expect(m.result).toBeNull();

    const seat = m.state.turn;
    m.state.dice = [];
    m.state.first = null;
    expect(mayDouble(m.state)).toBe(true);
    await m.move(['double']);
    expect(m.turn).toEqual([1 - seat]);
    expect(await m.refused(['roll'])).toMatch(/double/);
    await m.move(['take']);
    expect(m.state.cube).toEqual({ value: 2, owner: 1 - seat, offered: false });
    expect(m.state.dice).toHaveLength(2);

    Object.assign(m.state, { turn: 0, dice: [], cube: { value: 2, owner: 0, offered: false } });
    m.match.turn = [0];
    await m.move(['double']);
    await m.move(['drop']);
    expect(m.state.score).toEqual([3, 0]);

    Object.assign(m.state, { turn: 0, dice: [4, 2], sides: [side({ 2: 1 }), far] });
    m.match.turn = [0];
    await m.move(['play', [[2, 4]]]);
    expect(m.state.crawford).toBe(1);
    m.state.dice = [];
    expect(mayDouble(m.state)).toBe(false);
  });

  it('finishes games at each strength', async () => {
    for (const level of ['easy', 'medium'] as const) {
      const m = await play(game, { seed: level });
      await m.autoplay(level);
      expect(m.result?.winners).toHaveLength(1);
    }
    const m = await play(game, { settings: { length: '3' } });
    await m.autoplay('medium');
    expect(Math.max(...m.state.score)).toBeGreaterThanOrEqual(3);
  });

  it('makes its five point with 3-1', async () => {
    const m = await arranged([opening(), opening()], [3, 1]);
    const [, hops] = (await m.bot(0, 'hard')) as ['play', [number, number][]];
    expect(hops.map((h) => h.join('/')).sort()).toEqual(['6/1', '8/3']);
  });
});
