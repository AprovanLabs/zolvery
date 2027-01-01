import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { help } from './play';
import { begin, build, cellCode, FILLED, FLOORS, parse, step, WALL } from './yard';

/** A yard drawn in rows, with pieces as capitals or @. */
function yard(rows: string[], tricks = '') {
  const map: Record<string, number> = {
    '@': 0,
    B: 1,
    R: 2,
    S: 3,
    T: 4,
    X: 5,
    O: 6,
    H: 7,
    M: 8,
    '!': 9,
    Y: 10,
    P: 11,
  };
  const floor: number[] = [];
  const found: [number, number][] = [];
  [...rows.join('')].forEach((ch, c) => {
    if (ch in map) {
      found.push([map[ch], c]);
      floor.push(0);
    } else floor.push(FLOORS.indexOf(ch));
  });
  found.sort((a, b) => a[0] - b[0]);
  return build(
    rows[0].length,
    floor,
    found.map((f) => f[0]),
    found.map((f) => f[1]),
    new Set(tricks === 'f' ? ['plow'] : []),
  );
}
const run = (r: ReturnType<typeof yard>, way: string) =>
  [...way].reduce((p, c) => step(r, p, 'urdl'.indexOf(c)) ?? p, begin(r));

const SMALL = `- 4 ...o........ @${cellCode(0)}b${cellCode(1)}`;

describe('odd haul', () => {
  it('slides on ice and fills pits', () => {
    const r = yard(['@B~~_.', '......', '......']);
    const p = run(r, 'r');
    expect(p.at).toEqual([1, -1]);
    expect(p.floor[4]).toBe(FILLED);
  });

  it('holds gates open with a button', () => {
    const r = yard(['@Bp..', '..g..', '.....']);
    expect(run(r, 'd').at[0]).toBe(5);
    expect(run(r, 'rd').at).toEqual([6, 2]);
    expect(run(r, 'rdr').at).toEqual([7, 2]);
  });

  it('moves twins together and seesaws apart', () => {
    expect(run(yard(['@T...', '.....', '.T...']), 'r').at).toEqual([1, 2, 12]);
    expect(run(yard(['@O...', '.....', '..O..']), 'r').at).toEqual([1, 2, 11]);
  });

  it('mixes tricks', () => {
    // A blast opens the way for a magnet to pull a block down.
    const r = yard(['..B..', '..#..', '@!.#.', '..M..']);
    const p = run(r, 'rr');
    expect(r.floor[7]).toBe(WALL);
    expect(p.floor[7]).toBe(0);
    expect(p.at).toEqual([11, 12, 17, -1]);
    expect(run(yard(['@BB..', '.....', '.....'], 'f'), 'r').at).toEqual([1, 2, 3]);
  });

  it('plays, undoes, and solves', async () => {
    const m = await play(game, { content: SMALL });
    expect(await m.view(0)).not.toHaveProperty('solution');
    expect(await m.refused(['step', [[0, [0]]]])).toMatch(/in the way/);
    expect(await m.refused(['step', [[0, [7]]]])).toMatch(/Move up/);
    await m.move(['step', [[0, [1]]]]);
    await m.move(['step', [[0, []]]]);
    expect(m.state.steps).toEqual([]);
    await m.move(['step', [[0, [1, 1]]]]);
    expect(m.result?.winners).toEqual([0]);
    await expect(play(game, { content: `${SMALL}=d` })).rejects.toThrow(/solve/);
  });

  it('hints from wherever the player stands', async () => {
    const y = parse('- 4 ...........o @8b5').yard;
    expect(help({ ...y, steps: [1, 3], solution: [0, 1, 1] })).toEqual([1, 3, 0, 1]);
    const m = await play(game, { daily: true });
    await m.move(['hint']);
    expect(m.state.steps.length).toBeGreaterThan(0);
    await m.autoplay();
    expect(m.result?.label).toBe('Solved with 1 hint');
  });
});
