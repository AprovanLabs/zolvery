import { describe, expect, it } from 'vitest';
import { puzzleBank, type Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import {
  type Act,
  charge,
  eaten,
  Field,
  finished,
  g,
  help,
  nudgeable,
  parse,
  problem,
  reach,
  route,
  type Step,
  search,
  solver,
  stand,
  turn,
  write,
} from './garden';
import bank from './puzzles.txt';

// Goat 1 runs up column b and goat 2 along row 4. Nudging goat 1 into
// column c, where the second gardener waits, parks it in goat 2's way.
const GARDEN = 'b1^ a4> / b6 f4 / a2 c5';
const at = g.parse;
const WAY: Act[] = [[0, at('a1'), 0]];
const { garden } = parse(GARDEN);
const puzzles = puzzleBank(bank);
const { solve } = solver(bank);

describe('cabbage watch', () => {
  it('keeps a bank of distinct gardens', () => {
    const lines = bank.trim().split(/\n+/);
    expect(lines).toHaveLength(800);
    expect(new Set(lines.map((l) => l.split('=')[0])).size).toBe(800);
    for (let i = 0; i < lines.length; i += 20) expect(write(...parts(lines[i]))).toBe(lines[i]);
  });

  it.each<Strength>(['easy', 'medium', 'hard'])('solves %s gardens', (level) => {
    for (let i = 0; i < puzzles.count(level); i += 50) {
      const { garden: p, answer } = parse(puzzles.get(level, i));
      expect(eaten(charge(p, stand(p)))).toBeGreaterThanOrEqual(level === 'easy' ? 2 : 3);
      expect(answer).toHaveLength(level === 'easy' ? 2 : 3);
      expect(new Field(p).lost()).toBe(eaten(charge(p, stand(p))));
      expect(solve({ ...p })).toEqual([...answer, 'go']);
    }
  });

  it('charges in number order until stopped', () => {
    const run = charge(garden, stand(garden));
    expect(run[0]).toEqual({ goat: 0, from: at('b1'), to: at('b6'), ate: at('b6'), wall: -1 });
    expect(run[1].ate).toBe(at('f4'));
    const saved = charge(garden, stand(garden, WAY));
    expect(saved[0]).toEqual({ goat: 0, from: at('c1'), to: at('c4'), ate: -1, wall: at('c5') });
    expect(saved[1]).toEqual({ goat: 1, from: at('a4'), to: at('b4'), ate: -1, wall: at('c4') });
    const open = parse('a1> b3v / f1 / f6').garden;
    expect(charge(open, stand(open))[1]).toMatchObject({ to: at('b1'), wall: -1 });
  });

  it('walks three squares around things and nudges onward', () => {
    const s = stand(garden);
    const back = reach(garden, s, 0);
    expect(back.has(at('a1'))).toBe(true);
    expect(back.has(at('d2'))).toBe(true);
    expect(back.has(at('e2'))).toBe(false);
    expect(back.has(at('b1'))).toBe(false);
    expect(route(back, at('c1'))).toHaveLength(4);
    expect(nudgeable(garden, s, 0, at('a1'))).toEqual([0]);
    expect(nudgeable(garden, s, 0, at('b2'))).toEqual([]);
    const tight = parse('b1^ / c1 b6 / a1').garden;
    expect(nudgeable(tight, stand(tight), 0)).toEqual([]);
  });

  it('lets each gardener act once', () => {
    const plot = (steps: Step[]) => ({ ...garden, steps });
    expect(problem(plot([]), [0, at('a1'), -1])).toBe('');
    expect(problem(plot([[0, at('a1'), -1]]), [0, at('a1'), 0])).toBe('');
    expect(problem(plot(WAY), [0, at('a2'), -1])).toMatch(/already/);
    expect(
      problem(
        plot([
          [0, at('a1'), -1],
          [1, at('c4'), -1],
        ]),
        [0, at('a1'), 0],
      ),
    ).toMatch(/already/);
    expect(problem(plot([]), [0, at('a2'), -1])).toMatch(/Walk somewhere/);
    expect(problem(plot([]), [0, at('f1'), -1])).toMatch(/3 squares/);
    expect(problem(plot([]), [0, at('a2'), 0])).toMatch(/nudged/);
    expect(problem(plot([]), [5, 0, -1])).toMatch(/gardener/);
    expect(problem(plot([]), 'jump')).toMatch(/gardener/);
    expect(problem(plot(['go']), WAY[0])).toMatch(/charged/);
  });

  it('searches the same moves the rules allow', () => {
    const f = new Field(garden);
    for (const a of f.all()) {
      expect(problem({ ...garden, steps: [] }, a)).toBe('');
      const was = f.play(a);
      expect(f.lost()).toBe(eaten(charge(garden, stand(garden, [a]))));
      f.undo(a, was);
    }
    expect(f.key()).toBe(new Field(garden).key());
    expect(search(garden)).toEqual(WAY);
    const turned = parse(turn(write(garden, WAY), 5));
    expect(finished({ ...turned.garden, steps: [...turned.answer, 'go'] })).toBe(true);
  });

  it('wins only when every cabbage is safe', async () => {
    const m = await play(game, { content: GARDEN });
    expect(await m.view(0)).not.toHaveProperty('solution');
    await m.move(['step', [[0, ['go']]]]);
    expect(m.result).toBeFalsy();
    expect(await m.refused(['step', [[1, WAY]]])).toMatch(/charged/);
    await m.move(['step', [[0, [...WAY]]]]);
    expect(m.result).toBeFalsy();
    await m.move(['step', [[1, ['go']]]]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
  });

  it('refuses gardens that make no sense', async () => {
    expect(() => parse('hello')).toThrow(/goats, cabbages/);
    expect(() => parse('a1x / b1 / c1')).toThrow(/face/);
    expect(() => parse('a1> / a1 / c1')).toThrow(/twice/);
    expect(() => parse('a1> / g1 / c1')).toThrow(/square/);
    expect(() => parse('a1> / b2 / c1')).toThrow(/danger/);
    expect(() => parse(`${GARDEN} = 1a1`)).toThrow(/save every/);
    await expect(play(game, { content: 'a1> / b1 / f6' })).rejects.toThrow(/No way/);
    const hopeless = 'a1> a2> a3> a4> / f1 f2 f3 f4 / c5 d5 e5';
    await expect(play(game, { content: hopeless })).rejects.toThrow(/No way/);
  });

  it('helps and lets the bot finish', async () => {
    const solution: Step[] = [...WAY, 'go'];
    expect(help({ ...garden, steps: [[1, at('d5'), -1]], solution })).toEqual(WAY);
    const split: Step[] = [
      [0, at('a1'), -1],
      [0, at('a1'), 0],
    ];
    expect(help({ ...garden, steps: split, solution })).toEqual([...split, 'go']);
    const a = await play(game, { daily: true, day: '2026-12-30' });
    const b = await play(game, { daily: true, day: '2026-12-30', seed: 'x' });
    expect(write(a.state)).toBe(write(b.state));
    await a.move(['hint']);
    expect(a.state.steps).toHaveLength(1);
    await a.autoplay();
    expect(a.result?.label).toBe('Solved with 1 hint');
    expect(await a.entries()).toEqual([]);
  });
});

function parts(text: string) {
  const p = parse(text);
  return [p.garden, p.answer] as const;
}
