import { describe, expect, it } from 'vitest';
import { readSteps } from 'zolvery';
import { play } from 'zolvery/test';
import { board, pen, verdict } from './field';
import { game } from './game';
import bank from './puzzles.txt';

// One push up shuts the sheep into three squares.
const FIELD = 's..##/##.../##b../##@.. 3';

describe('just enough grass', () => {
  it('counts the grass the sheep can reach', () => {
    const f = board.room(FIELD);
    expect(f.extra).toEqual({ sheep: 0, size: 3 });
    expect(pen(f, f.start).cells).toHaveLength(11);
    expect(pen(f, f.start).inside).toBe(true);
    const end = board.step(f, f.start, 0)!;
    expect(pen(f, end)).toEqual({ cells: [0, 1, 2], inside: false });
    expect(board.won(f, end)).toBe(true);
    expect(verdict(f, f.start)).toBe('8 squares too many.');
  });

  it('needs the dog outside and the exact size', () => {
    const f = board.room('s.@##/##b../##.../##... 3');
    expect(pen(f, f.start)).toEqual({ cells: [0, 1, 2], inside: true });
    expect(board.won(f, f.start)).toBe(false);
    expect(verdict(f, f.start)).toMatch(/inside/);
    const big = board.room(FIELD.replace(' 3', ' 4'));
    const end = board.step(big, big.start, 0)!;
    expect(board.won(big, end)).toBe(false);
    expect(verdict(big, end)).toBe('Too small by 1 square.');
  });

  it('keeps the sheep in place', () => {
    const f = board.room('s@b./.... 3');
    expect(board.step(f, f.start, 3)).toBeNull();
  });

  it('refuses fields that make no sense', () => {
    expect(() => board.room('@b../.... 3')).toThrow(/one sheep/);
    expect(() => board.room('s@b./....')).toThrow(/size of the pen/);
    expect(() => board.rules().read(`${FIELD}=r`)).toThrow(/doesn't solve/);
  });

  it('wins once the pen is right', async () => {
    const m = await play(game, { content: FIELD });
    expect(await m.view(0)).not.toHaveProperty('solution');
    expect(await m.refused(['step', [[0, [2]]]])).toMatch(/in the way/);
    await m.move(['step', [[0, [0]]]]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
  });

  it('plays the same field for everyone on a day', async () => {
    const m = await play(game, { daily: true, day: '2027-01-01' });
    expect(bank).toContain(`${m.state.board}=`);
    await m.move(['hint']);
    await m.autoplay();
    expect(m.result?.label).toBe('Solved with 1 hint');
  });

  it('solves the first stored field', () => {
    const [text, way] = bank.split('\n')[0].split('=');
    const p = { board: text };
    expect(board.won(board.room(p), board.now(p, readSteps(way)))).toBe(true);
  });
});
