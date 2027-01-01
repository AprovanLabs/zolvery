import { describe, expect, it } from 'vitest';
import { edgeGrid, readMaze } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { cuts, LEVELS, problem, shortest, solve } from './hedge';

describe('blunt shears', () => {
  it('makes mazes where snipping saves steps', async () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const { state: s } = await play(game, { daily: false, settings: { level }, seed: level });
      const m = readMaze(s);
      expect(s.snips).toBe(LEVELS[level].snips);
      expect(s.solution).toHaveLength(s.par);
      expect(s.solution[s.par - 1]).toBe(s.exit);
      expect(cuts(m, s.start, s.solution)).toHaveLength(s.snips);
      expect(m.path(s.start, s.exit)!.length - 1).toBeGreaterThan(s.par);
      const straight =
        Math.abs(m.grid.row(s.start) - m.grid.row(s.exit)) +
        Math.abs(m.grid.col(s.start) - m.grid.col(s.exit));
      expect(s.par).toBeGreaterThan(straight);
    }
  });

  it('hides the best snips on hard', async () => {
    const { state: s } = await play(game, {
      daily: false,
      settings: { level: 'hard' },
      seed: 'sly',
    });
    // Taking the single best snip each time falls short.
    const walls = s.walls.slice();
    let length = 0;
    for (let k = 0; k < s.snips; k++) {
      const m = readMaze({ ...s, walls });
      const way = shortest(m, s.start, s.exit, 1)!;
      length = way.length;
      for (const e of cuts(m, s.start, way)) walls[e] = 0;
    }
    expect(length).toBeGreaterThan(s.par);
  });

  it('refuses bad steps', async () => {
    const t = await play(game, { daily: false, settings: { level: 'easy' }, seed: 'easy' });
    const s = t.state;
    const m = readMaze(s);
    await t.refused(['step', [[0, [-1]]]]);
    await t.refused(['step', [[0, [s.start]]]]);
    const next = m.neighbors(s.start)[0];
    await t.refused(['step', [[0, [next, s.start]]]]);
  });

  it('allows only so many snips', () => {
    // Three cells in a row, walled apart.
    const h = {
      rows: 1,
      cols: 3,
      walls: edgeGrid(1, 3).fillEdges(1),
      start: 0,
      exit: 2,
      snips: 1,
      par: 2,
    };
    expect(problem(h, [], 1)).toBe('');
    expect(problem(h, [1], 2)).toMatch(/no snips/);
    expect(solve(h)).toBeNull();
    expect(solve({ ...h, snips: 2 })).toEqual([1, 2]);
  });

  it('ends at once on the shortest way', async () => {
    const t = await play(game, { daily: true, seed: 'a' });
    expect(await t.view(0)).not.toHaveProperty('solution');
    await t.move(['step', [[0, t.state.solution]]]);
    expect(t.result?.label).toBe(`Out in ${t.state.par} steps, the shortest way`);
    expect(await t.entries()).toMatchObject([{ board: 'today', value: t.state.par }]);
  });

  it('waits after a longer walk', async () => {
    const t = await play(game, { daily: true, seed: 'a' });
    const long = readMaze(t.state).path(t.state.start, t.state.exit)!.slice(1);
    await t.move(['step', [[0, long]]]);
    expect(t.result).toBeNull();
    await t.move(['finish']);
    expect(t.result?.label).toBe(`Out in ${long.length} steps`);
  });

  it('hints through the next snip', async () => {
    const t = await play(game, { daily: true, seed: 'a' });
    const m = readMaze(t.state);
    await t.move(['hint']);
    expect(cuts(m, t.state.start, t.state.steps)).toHaveLength(
      Math.min(1, cuts(m, t.state.start, t.state.solution).length),
    );
    for (let k = 0; k < 4 && !t.result; k++) await t.move(['hint']);
    expect(t.state.steps).toHaveLength(t.state.par);
    expect(t.result?.winners).toEqual([0]);
  });

  it('gives everyone the same maze for a seed and lets a bot out', async () => {
    const a = await play(game, { daily: true, seed: 'b' });
    const b = await play(game, { daily: true, seed: 'b' });
    expect(a.state.walls).toEqual(b.state.walls);
    expect(solve(a.state)).toHaveLength(a.state.par);
    await a.autoplay();
    expect(a.result?.winners).toEqual([0]);
  });
});
