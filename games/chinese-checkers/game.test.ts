import { describe, expect, it } from 'vitest';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import {
  advance,
  CORNER,
  CORNERS,
  canMove,
  G,
  GRACE,
  home,
  left,
  OUT,
  opposite,
  piecesOf,
  ROUNDS,
  type State,
  start,
} from './board';
import { choose } from './bot';
import { game } from './game';

const at = G.at;
const go = (from: number, to: number): ['move', { from: number; to: number }] => [
  'move',
  { from, to },
];
const from = (state: State) =>
  play<typeof game>({ ...game, setup: () => state }, { seats: state.corners.length });

/** A position with the given marbles for each seat. */
function position(sides: number[][], more: Partial<State> = {}): State {
  const s = start(sides.length, false, sides[0].length);
  s.board = G.fill(0);
  sides.forEach((cells, seat) => {
    for (const i of cells) {
      expect(i).toBeGreaterThanOrEqual(0);
      s.board[i] = seat + 1;
    }
  });
  return { ...s, ...more };
}
const goal = CORNERS[3];

describe('chinese checkers', () => {
  it('seats two to six players in the corners of the star', async () => {
    expect(G.size).toBe(121);
    for (const c of CORNERS) expect(c).toHaveLength(10);
    expect(CORNER.filter((k) => k < 0)).toHaveLength(61);
    for (let n = 2; n <= 6; n++) {
      const m = await play(game, { seats: n });
      expect(m.manifest.shared).toBe(true);
      expect(m.state.corners).toHaveLength(n);
      for (let seat = 0; seat < n; seat++) {
        const mine = piecesOf(m.state.board, seat);
        expect(mine).toHaveLength(10);
        for (const i of mine) expect(CORNER[i]).toBe(m.state.corners[seat]);
      }
      expect(m.turn).toEqual([0]);
    }
    expect(start(2).corners).toEqual([0, 3]);
    for (const k of start(3).corners) expect(start(3).corners).not.toContain(opposite(k));
    for (const k of start(4).corners) expect(start(4).corners).toContain(opposite(k));
  });

  it('plays a shorter game with six marbles each', async () => {
    const m = await play(game, { settings: { marbles: '6' } });
    expect(piecesOf(m.state.board, 0)).toHaveLength(6);
    expect(m.state.board[CORNERS[0][0]]).toBe(1);
  });

  it('steps one hole and refuses what is not allowed', async () => {
    const m = await play(game);
    expect(await m.refused(['move', null])).toMatch(/Pick a marble/);
    expect(await m.refused(go(0, 500))).toMatch(/Pick a marble/);
    expect(await m.refused(go(CORNERS[3][9], at(-4, 3)))).toMatch(/own marbles/);
    expect(await m.refused(go(at(5, -3), at(5, -2)))).toMatch(/taken/);
    expect(await m.refused(go(at(5, -3), at(3, -2)))).toMatch(/can't get there/);
    await m.move(go(at(5, -3), at(4, -3)));
    expect(m.state.board[at(4, -3)]).toBe(1);
    expect(m.turn).toEqual([1]);
    expect(m.state.recent).toEqual([{ seat: 0, path: [at(5, -3), at(4, -3)] }]);
  });

  it('chains jumps over anyone and leaves them in place', async () => {
    const m = await from(
      position([
        [at(2, -3), at(2, 0)],
        [at(2, -2), at(1, 1)],
      ]),
    );
    // Over a rival, over a friend, then turning over another rival.
    await m.move(go(at(2, -3), at(0, 1)));
    expect(m.state.recent[0].path).toEqual([at(2, -3), at(2, -1), at(2, 1), at(0, 1)]);
    expect(m.state.board[at(2, -2)]).toBe(2);
    expect(m.state.board[at(2, 0)]).toBe(1);
  });

  it('never mixes a step with a jump or jumps two marbles at once', async () => {
    const m = await from(
      position([
        [at(0, -3), at(0, 0)],
        [at(0, -2), at(0, 1)],
      ]),
    );
    expect(await m.refused(go(at(0, -3), at(-1, -1)))).toMatch(/can't get there/);
    expect(await m.refused(go(at(0, -3), at(0, 2)))).toMatch(/can't get there/);
  });

  it('passes through other corners without stopping in them', async () => {
    const m = await from(
      position([
        [at(-1, 3), at(0, 4)],
        [at(-1, 4), at(-4, 0)],
      ]),
    );
    expect(CORNER[at(-1, 5)]).toBe(4);
    expect(await m.refused(go(at(-1, 3), at(-1, 5)))).toMatch(/can't get there/);
    await m.move(go(at(-1, 3), at(1, 3)));
    expect(m.state.recent[0].path).toEqual([at(-1, 3), at(-1, 5), at(1, 3)]);
  });

  it('allows long jumps only when chosen', async () => {
    const sides = [[at(0, -4)], [at(0, -2)]];
    const classic = await from(position(sides));
    expect(await classic.refused(go(at(0, -4), at(0, 0)))).toMatch(/can't get there/);
    const long = await from(position(sides, { long: true }));
    expect(await long.refused(go(at(0, -4), at(0, -1)))).toMatch(/can't get there/);
    await long.move(go(at(0, -4), at(0, 0)));
    expect(long.state.board[at(0, 0)]).toBe(1);
    expect((await play(game, { settings: { jumps: 'long' } })).state.long).toBe(true);
  });

  it('wins with every marble home', async () => {
    const out = at(-4, 3);
    const m = await from(position([[...goal.slice(0, 9), out], CORNERS[0].slice()]));
    expect(home(m.state, 0)).toBe(9);
    await m.move(go(out, goal[9]));
    expect(m.result).toEqual({ winners: [0], label: 'All 10 marbles home' });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0, value: 1 }]);
  });

  it('wins with six marbles anywhere in the goal', async () => {
    const m = await from(position([[...goal.slice(4, 9), at(-4, 3)], CORNERS[0].slice(0, 6)]));
    await m.move(go(at(-4, 3), goal[9]));
    expect(m.result?.winners).toEqual([0]);
  });

  it('stops a rival from blocking the goal for good', async () => {
    const sides = [
      [...goal.slice(1, 9), at(-4, 3), at(0, 0)],
      [goal[0], ...CORNERS[0].slice(0, 9)],
    ];
    const early = await from(position(sides));
    await early.move(go(at(-4, 3), goal[9]));
    expect(early.result).toBeNull();

    const late = await from(position(sides, { turns: GRACE * 2 }));
    await late.move(go(at(-4, 3), goal[9]));
    expect(late.result).toEqual({ winners: [0], label: 'Filled every open hole in the goal' });
  });

  it('skips a player who cannot move', async () => {
    const tip = CORNERS[2][0];
    const wall = G.within(tip, 2);
    const s = position([[at(3, 0), ...wall], [tip], [at(-3, 3)]]);
    expect(canMove(s, 1)).toBe(false);
    const m = await from(s);
    await m.move(go(at(3, 0), at(3, 1)));
    expect(m.turn).toEqual([2]);
    expect(m.state.turns).toBe(2);
  });

  it('gives the win to whoever is furthest along at the limit', async () => {
    const m = await from(position([[at(-3, 1)], [at(0, 3)]], { turns: ROUNDS * 2 - 1, turn: 1 }));
    await m.move(go(at(0, 3), at(0, 2)));
    expect(m.result).toEqual({ winners: [0], label: `Furthest along after ${ROUNDS} rounds` });

    const s = position([[at(0, -1)], [at(0, 2)]], { turns: ROUNDS * 2 - 1, turn: 1 });
    advance(s, [at(0, 2), at(0, 3)]);
    expect(left(s, 0)).toBe(left(s, 1));
    expect(s.winners).toEqual([0, 1]);
  });

  it('takes the winning move at every strength', async () => {
    const m = await from(position([[...goal.slice(0, 9), at(-4, 3)], CORNERS[0].slice()]));
    for (const level of ['easy', 'medium', 'hard'] as const)
      expect(await m.bot(0, level)).toEqual(go(at(-4, 3), goal[9]));
  });

  it('finds a long chain of jumps', async () => {
    const s = position([
      [at(3, -2), at(4, 0)],
      [at(2, -1), at(0, 0), at(-2, 1)],
    ]);
    const m = await from(s);
    for (const level of ['medium', 'hard'] as const) {
      const [, to] = (await m.bot(0, level)) as unknown as ['move', { from: number; to: number }];
      expect(OUT[3][to.to] - OUT[3][to.from]).toBeGreaterThanOrEqual(4);
    }
  });

  it('finishes the game without shuffling in place', () => {
    const random = chance('ab'.repeat(32));
    const s = position([
      [...goal.slice(0, 8), at(-4, 2), at(-4, 3)],
      [...CORNERS[0].slice(0, 8), at(4, -2), at(4, -1)],
    ]);
    s.turns = 100;
    for (let k = 0; k < 6 && !s.over; k++) advance(s, choose(s, s.turn, 'hard', random));
    expect(s.over).toBe('home');
  });

  it('plays legal moves at every strength', async () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const m = await play(game, { seed: level, seats: 3 });
      await m.move((await m.bot(0, level))!);
      expect(m.turn).toEqual([1]);
    }
  });
});
