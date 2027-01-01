import { describe, expect, it } from 'vitest';
import { chance } from '../runtime/chance';
import { edgeGrid } from './edges';
import { flood } from './flood';
import { ORTHO } from './grid';
import { generateMaze, readMaze } from './maze';

const seed = (i = 1) => chance(i.toString(16).padStart(64, '0'));
const openings = (walls: number[]) => walls.filter((w) => !w).length;

describe('generateMaze', () => {
  it('joins every cell with exactly one way between any two', () => {
    const maze = generateMaze(seed(), { rows: 7, cols: 9 });
    const m = readMaze(maze);
    expect(maze.start).toBe(54);
    expect(openings(maze.walls)).toBe(62);
    expect(flood(m, maze.start, () => true)).toHaveLength(62);
    expect(m.grid.edges.filter((e) => m.grid.rim(e)).every((e) => maze.walls[e])).toBe(true);
    expect(maze.exit).toBe(m.farthest(maze.start));
  });

  it('repeats for one seed and differs for another', () => {
    const a = generateMaze(seed(1), { rows: 8 });
    expect(generateMaze(seed(1), { rows: 8 })).toEqual(a);
    expect(generateMaze(seed(2), { rows: 8 }).walls).not.toEqual(a.walls);
  });

  it('branches more when less winding', () => {
    const ends = (winding: number) => {
      let n = 0;
      for (let i = 1; i <= 10; i++)
        n += readMaze(generateMaze(seed(i), { rows: 10, winding })).deadEnds().length;
      return n;
    };
    expect(ends(0)).toBeGreaterThan(ends(1));
  });

  it('leans passages across or down', () => {
    const g = edgeGrid(10);
    const across = (grain: number) => {
      const { walls } = generateMaze(seed(), { rows: 10, grain });
      return g.edges.filter((e) => !walls[e] && !g.flat(e)).length;
    };
    expect(across(1)).toBeGreaterThan(across(0));
    expect(across(-1)).toBeLessThan(across(0));
  });

  it('opens loops and rooms', () => {
    const looped = generateMaze(seed(), { rows: 8, loops: 1 });
    expect(openings(looped.walls)).toBeGreaterThan(63);
    expect(readMaze(looped).deadEnds()).toHaveLength(0);
    const rooms = generateMaze(seed(), { rows: 10, rooms: 3, roomSize: 3 });
    expect(openings(rooms.walls)).toBeGreaterThanOrEqual(99 + 12);
  });

  it('keeps to a shape', () => {
    const g = edgeGrid(7);
    const keep = (i: number) => Math.abs(g.row(i) - 3) + Math.abs(g.col(i) - 3) <= 3;
    const maze = generateMaze(seed(), { rows: 7, keep });
    const m = readMaze(maze);
    expect(keep(maze.start) && keep(maze.exit)).toBe(true);
    expect(m.routes(maze.start).reached).toHaveLength(g.cells.filter(keep).length - 1);
  });

  it('honors a given start and exit and tries for a long way', () => {
    const maze = generateMaze(seed(), { rows: 8, start: 0, exit: 63, least: 20 });
    expect([maze.start, maze.exit]).toEqual([0, 63]);
    expect(readMaze(maze).path(0, 63)!.length - 1).toBeGreaterThanOrEqual(20);
    // Out of reach, it still returns a maze.
    expect(generateMaze(seed(), { rows: 4, least: 100, tries: 3 }).walls).toHaveLength(40);
    const picked = generateMaze(seed(), { rows: 6, playable: (x) => x.exit % 2 === 0 });
    expect(picked.exit % 2).toBe(0);
  });

  it('handles a single cell', () => {
    const maze = generateMaze(seed(), { rows: 1 });
    expect(maze).toEqual({ rows: 1, cols: 1, walls: [1, 1, 1, 1], start: 0, exit: 0 });
  });
});

describe('readMaze', () => {
  // 0 1 2
  //     5
  // 6 7 8, with 3 and 4 shut off.
  const g = edgeGrid(3);
  const walls = g.fillEdges(() => 1);
  for (const [a, b] of [
    [0, 1],
    [1, 2],
    [2, 5],
    [5, 8],
    [8, 7],
    [7, 6],
  ])
    walls[g.between(a, b)] = 0;
  const m = readMaze({ rows: 3, cols: 3, walls });

  it('moves through openings', () => {
    expect(m.neighbors(2).sort()).toEqual([1, 5]);
    expect(m.canStep(0, 1)).toBe(true);
    expect(m.canStep(0, 3)).toBe(false);
    expect(m.walled(0, 3)).toBe(true);
    expect(m.walled(0, 4)).toBe(false);
    expect(m.step(0, ORTHO[1])).toBe(1);
    expect(m.step(0, ORTHO[0])).toBe(-1);
    expect(m.ahead(0, ORTHO[1])).toEqual([1, 2]);
    expect(m.follow(0, ORTHO[1])).toEqual([1, 2, 5, 8, 7, 6]);
    expect(m.follow(0, ORTHO[1], (i) => i === 5)).toEqual([1, 2, 5]);
  });

  it('measures ways', () => {
    expect(m.path(1, 5)).toEqual([1, 2, 5]);
    expect(m.path(0, 4)).toBeNull();
    expect(m.farthest(0)).toBe(6);
    expect(m.deadEnds()).toEqual([0, 6]);
    expect(m.junctions()).toEqual([]);
  });

  it('scatters by walking distance', () => {
    const got = m.scatter(seed(), 5, { from: [0, 1, 2, 5, 8, 7, 6], gap: 3, taken: [0] });
    expect(got.length).toBeGreaterThan(0);
    for (const i of got) expect(m.routes(0).steps[i]).toBeGreaterThanOrEqual(3);
  });
});
