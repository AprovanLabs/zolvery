import { describe, expect, it } from 'vitest';
import type { Point } from 'zolvery';
import { toShot } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { COURSES, dist, INSET, LONGEST_RUN, R, type State, start, W } from './lawn';
import summary from './summary';

const c = COURSES.full;
const [A, B] = c.route;
const lawn = (spots: Point[], more: Partial<State> = {}): State => ({
  ...start('full', spots.length),
  spots,
  ...more,
});
const from = (s: State) =>
  play<typeof game>({ ...game, setup: () => s }, { seats: s.spots.length });
const shot = (x: number, y: number, d: number) => toShot(x, y, c.lawn.powerFor(d) / 1000);
const AWAY: Point = [800, 520];

describe('croquet', () => {
  it('starts every ball on open grass', async () => {
    const m = await play(game, { seats: 4 });
    expect(m.state.spots).toHaveLength(4);
    for (const [i, p] of m.state.spots.entries())
      expect(c.lawn.free(m.state.spots, p!, i)).toBe(true);
    expect((await m.summary(summary))?.scores).toEqual([0, 0, 0, 0]);
  });

  it('refuses bad strokes', async () => {
    const m = await play(game);
    expect(await m.refused(['hit', 'hard'])).toMatch(/Aim/);
    expect(await m.refused(['hit', { ...shot(1, 0, 100), kind: 'roll' }])).toMatch(/first/);
    expect(await m.refused(['hit', { ...shot(1, 0, 100), kind: 'fly' }])).toMatch(/Choose/);
  });

  it('earns another shot through the right hoop the right way', async () => {
    const m = await from(lawn([[A.x - 120, A.y], AWAY]));
    await m.move(['hit', shot(1, 0, 220)]);
    expect(m.state.scores).toEqual([1, 0]);
    expect(m.turn).toEqual([0]);
    expect(m.state.left).toBe(1);

    const wrong = await from(lawn([[A.x + 120, A.y], AWAY]));
    await wrong.move(['hit', shot(-1, 0, 220)]);
    expect(wrong.state.scores).toEqual([0, 0]);
    expect(wrong.turn).toEqual([1]);
  });

  it('counts two hoops in one stroke', async () => {
    const m = await from(lawn([[A.x - 100, A.y], AWAY]));
    await m.move(['hit', shot(1, 0, B.x - A.x + 200)]);
    expect(m.state.scores[0]).toBe(2);
    expect(m.state.left).toBe(2);
  });

  it('scores for a rival knocked through', async () => {
    const m = await from(
      lawn(
        [
          [A.x - 160, A.y],
          [A.x - 60, A.y],
        ],
        { scores: [3, 0] },
      ),
    );
    await m.move(['hit', shot(1, 0, 500)]);
    expect(m.state.scores).toEqual([3, 1]);
  });

  it('earns two shots for hitting a ball, once a turn', async () => {
    const m = await from(
      lawn([
        [300, 300 - 60],
        [450, 240],
      ]),
    );
    await m.move(['hit', shot(1, 0, 300)]);
    expect(m.state.left).toBe(2);
    expect(m.state.beside).toBe(1);
    expect(dist(m.state.spots[0]!, m.state.spots[1]!)).toBeLessThan(2 * R + 1);
    const theirs = m.state.spots[1]!;
    await m.move(['hit', { ...shot(0, 1, 100), kind: 'slip' }]);
    expect(m.state.spots[1]).toEqual(theirs);
    expect(m.state.left).toBe(1);
    await m.move(['hit', shot(0, -1, 200)]);
    expect(m.turn).toEqual([1]);
    expect(m.state.used).toEqual([]);
  });

  it('knocks the other ball away or rolls both on', async () => {
    const s = lawn(
      [
        [200, 240],
        [240, 240],
      ],
      { beside: 1, used: [1], left: 2, run: 1 },
    );
    const knock = await from(s);
    await knock.move(['hit', { ...shot(1, 0, 400), kind: 'knock' }]);
    expect(dist(knock.state.spots[0]!, [240, 240])).toBeLessThan(50);
    expect(knock.state.spots[1]![0]).toBeGreaterThan(500);
    const roll = await from(s);
    await roll.move(['hit', { ...shot(1, 0, 400), kind: 'roll' }]);
    expect(roll.state.spots[0]![0]).toBeGreaterThan(320);
  });

  it('ends a turn after five shots', async () => {
    const m = await from(lawn([[A.x - 120, A.y], AWAY], { run: LONGEST_RUN - 1 }));
    await m.move(['hit', shot(1, 0, 220)]);
    expect(m.state.scores[0]).toBe(1);
    expect(m.turn).toEqual([1]);
  });

  it('brings balls in from the edge', async () => {
    const m = await from(
      lawn([
        [700, 300],
        [100, 500],
      ]),
    );
    await m.move(['hit', shot(1, 0, 280)]);
    expect(m.state.spots[0]![0]).toBe(W - INSET);
  });

  it('wins by hitting the stake', async () => {
    for (const d of [260, 1200]) {
      const m = await from(lawn([[c.stake[0] - 60, c.stake[1] + 200], AWAY], { scores: [6, 2] }));
      await m.move(['hit', shot(60, -200, d)]);
      expect(m.result?.winners).toEqual([0]);
    }
    const early = await from(lawn([[c.stake[0], c.stake[1] + 200], AWAY]));
    await early.move(['hit', shot(0, -1, 400)]);
    expect(early.result).toBeNull();
  });

  it('gives the game to the leader after the last round', async () => {
    const m = await from(lawn([[100, 500], AWAY], { turn: 1, round: c.rounds, scores: [2, 4] }));
    await m.move(['hit', shot(0, -1, 60)]);
    expect(m.result?.winners).toEqual([1]);
  });

  it('lets the computer run an easy hoop', async () => {
    const m = await from(lawn([[A.x - 100, A.y], AWAY]));
    await m.move((await m.bot(0, 'hard'))!);
    expect(m.state.scores[0]).toBeGreaterThan(0);
  });
});
