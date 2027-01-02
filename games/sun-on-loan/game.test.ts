import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { beamLine } from './look';
import { beam, bend, board, FALLING, RISING } from './rules';

const shine = (text: string) => {
  const room = board.room(text);
  return beam(room, room.start);
};

// Walking around and pushing the mirror right puts it under the flower.
const ONE = '...*./>.r../..@../....r';

describe('sun on loan', () => {
  it('bends light a quarter turn off each mirror', () => {
    expect([0, 1, 2, 3].map((w) => bend(RISING, w))).toEqual([1, 0, 3, 2]);
    expect([0, 1, 2, 3].map((w) => bend(FALLING, w))).toEqual([3, 2, 1, 0]);
    const b = shine('.r.*f/...../....*/.^..r/@....');
    expect(b.used).toEqual([0, 1, 2]);
    expect(b.lit).toEqual([3, 14]);
    expect(b.heading).toBe(3);
    expect(b.cells[b.cells.length - 1]).toBe(17);
  });

  it('stops light at walls and the edge', () => {
    expect(shine('>..#*/@r...').cells).toEqual([1, 2]);
    const room = board.room('>..../@r..*');
    expect(beamLine(room, beam(room, room.start))).toEqual([
      [0.5, 0.5],
      [4.5, 0.5],
      [5, 0.5],
    ]);
  });

  it('lets light pass the walker and keeps mirrors off flowers', () => {
    expect(shine('>+*/r..').lit).toEqual([1, 2]);
    const room = board.room('>.../@r*.');
    expect(board.step(room, room.start, 1)).toBeNull();
  });

  it('refuses broken gardens', () => {
    expect(() => board.room('@r/*.')).toThrow(/sun/);
    expect(() => board.room('^v./@r*')).toThrow(/one sun/);
    expect(() => board.room('>../@r.')).toThrow(/flowers/);
    expect(() => board.room('>*./@..')).toThrow(/mirrors/);
    expect(() => board.room('>*./@r. 3')).toThrow(/nothing after/);
  });

  it('plays, undoes, and solves', async () => {
    const m = await play(game, { content: ONE });
    expect(await m.view(0)).not.toHaveProperty('solution');
    expect(await m.refused(['step', [[0, [7]]]])).toMatch(/Move up/);
    await m.move(['step', [[0, [3]]]]);
    await m.move(['step', [[0, []]]]);
    expect(m.state.steps).toEqual([]);
    await m.move(['step', [[0, [3, 0, 1]]]]);
    expect(m.result?.winners).toEqual([0]);
    await expect(play(game, { content: `${ONE}=l` })).rejects.toThrow(/solve/);
  });

  it('hints and finishes', async () => {
    const m = await play(game, { daily: true });
    await m.move(['hint']);
    expect(m.state.steps.length).toBeGreaterThan(0);
    await m.autoplay();
    expect(m.result?.label).toBe('Solved with 1 hint');
  });
});
