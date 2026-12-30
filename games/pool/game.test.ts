import { describe, expect, it } from 'vitest';
import { type Point, type Roll, replays, toShot } from 'zolvery';
import { play } from 'zolvery/test';
import { plans } from './bot';
import { game } from './game';
import { groupOf, judge, type Kind, left, MOST_SHOTS, type State, TABLE, targets } from './table';

/** A table after the break, holding only the balls given. */
function table(kind: Kind, balls: Record<number, Point>, more: Partial<State> = {}): State {
  const spots = Array<Point | null>(kind === 'eight' ? 16 : 10).fill(null);
  for (const [n, p] of Object.entries(balls)) spots[Number(n)] = p;
  return {
    kind,
    spots,
    turn: 0,
    groups: [null, null],
    hand: null,
    breaking: false,
    fouls: [0, 0],
    shots: 1,
    winner: null,
    why: '',
    over: false,
    replays: replays(),
    ...more,
  };
}
const from = (s: State) => play<typeof game>({ ...game, setup: () => s });
/** A straight shot up into the top side pocket. */
const LINE: [Point, Point] = [
  [500, 300],
  [500, 150],
];
const UP = toShot(0, -1, 0.35);
const rolled = (first: number, ...potted: number[]): Roll => ({
  spots: [],
  first,
  hits: [],
  drops: potted.map((body) => ({ body, hole: 0, zone: -1, t: 1, at: [0, 0] })),
  time: 2,
  cost: 0,
});

describe('pool', () => {
  it('racks fifteen balls with the 8 in the middle', async () => {
    const m = await play(game);
    const { spots } = m.state;
    expect(spots.filter(Boolean)).toHaveLength(16);
    expect(spots[8]![1]).toBeCloseTo(250, 0);
    const back = spots
      .map((p, n) => ({ p: p!, n }))
      .sort((a, b) => b.p[0] - a.p[0])
      .slice(0, 5)
      .sort((a, b) => a.p[1] - b.p[1]);
    expect([groupOf(back[0].n), groupOf(back[4].n)].sort()).toEqual(['solids', 'stripes']);
    for (let n = 0; n < 16; n++) expect(TABLE.free(spots, spots[n]!, n)).toBe(true);
    expect(m.manifest.shared).toBe(true);
  });

  it('racks nine balls with the 1 in front', async () => {
    const m = await play(game, { settings: { game: 'nine' } });
    const xs = m.state.spots.slice(1).map((p) => p![0]);
    expect(xs).toHaveLength(9);
    expect(xs[0]).toBe(Math.min(...xs));
  });

  it('refuses bad shots and placements', async () => {
    const m = await play(game);
    expect(await m.refused(['shoot', { x: 0, y: 0, power: 5 }])).toMatch(/direction/);
    expect(await m.refused(['shoot', 'hard'])).toMatch(/Aim/);
    expect(await m.refused(['shoot', { ...UP, at: [400, 250] }])).toMatch(/behind the line/);
    expect(await m.refused(['shoot', { ...UP, at: [1] }])).toMatch(/on the table/);
    await m.move(['shoot', { ...toShot(1, 0, 0.6), at: [200, 250] }]);
    expect(m.state.replays.recent[0].from[0]).toEqual([200, 250]);
    expect(m.state.breaking).toBe(false);
  });

  it('claims a group with the first ball sunk and shoots again', async () => {
    const m = await from(table('eight', { 0: LINE[0], 11: LINE[1], 3: [800, 400], 8: [200, 400] }));
    expect(await m.refused(['shoot', { ...UP, at: [100, 100] }])).toMatch(/stays/);
    await m.move(['shoot', UP]);
    expect(m.state.groups).toEqual(['stripes', 'solids']);
    expect(m.state.replays.recent[0]).toMatchObject({ potted: [11], took: 'stripes', again: true });
    expect(m.turn).toEqual([0]);
    expect(targets('eight', m.state.spots, 'stripes')).toEqual([8]);
  });

  it('gives ball in hand after a foul', async () => {
    const m = await from(table('eight', { 0: [300, 300], 3: [800, 400], 8: [200, 400] }));
    await m.move(['shoot', toShot(0, -1, 0.1)]);
    expect(m.state.replays.recent[0].foul).toBe('miss');
    expect(m.turn).toEqual([1]);
    expect(m.state.hand).toBe('table');
    expect(await m.refused(['shoot', { ...UP, at: [800, 400] }])).toMatch(/taken/);
    await m.move(['shoot', { ...toShot(1, 0, 0.3), at: [700, 400] }]);
    expect(m.state.hand).toBeNull();
  });

  it('puts a scratched cue ball back', async () => {
    const m = await from(table('eight', { 0: LINE[0], 3: [800, 400], 8: [200, 400] }));
    await m.move(['shoot', UP]);
    expect(m.state.replays.recent[0].foul).toBe('scratch');
    expect(m.state.spots[0]).toEqual([250, 250]);
  });

  it('judges eight-ball', () => {
    const s = table('eight', { 0: LINE[0], 3: [800, 400], 9: [700, 400], 8: [200, 400] });
    expect(judge({ ...s, breaking: true }, rolled(3, 3, 8))).toMatchObject({
      again: true,
      group: null,
      respot: 8,
      end: 0,
    });
    expect(judge(s, rolled(8))).toMatchObject({ foul: 'wrong' });
    expect(judge(s, rolled(3, 8)).end).toBe(-1);
    const g: State = { ...s, groups: ['solids', 'stripes'] };
    expect(judge(g, rolled(9)).foul).toBe('wrong');
    expect(judge(g, rolled(3, 9)).again).toBe(false);
    expect(judge(g, rolled(3, 3, 8)).end).toBe(-1);
    g.spots = g.spots.slice();
    g.spots[3] = null;
    expect(judge(g, rolled(8, 8)).end).toBe(1);
    expect(judge(g, rolled(8, 8, 0)).end).toBe(-1);
  });

  it('wins on the 8 and draws after too many shots', async () => {
    const m = await from(
      table('eight', { 0: LINE[0], 8: LINE[1], 9: [800, 400] }, { groups: ['solids', 'stripes'] }),
    );
    await m.move(['shoot', UP]);
    expect(m.result?.winners).toEqual([0]);
    const long = await from(
      table('eight', { 0: [300, 300], 3: [800, 400], 8: [200, 400] }, { shots: MOST_SHOTS - 1 }),
    );
    await long.move(['shoot', toShot(0, -1, 0.1)]);
    expect(long.result?.winners).toEqual([]);
  });

  it('judges nine-ball', () => {
    const s = table('nine', { 0: LINE[0], 2: [800, 400], 5: [700, 400], 9: [200, 400] });
    expect(targets('nine', s.spots, null)).toEqual([2]);
    expect(judge(s, rolled(2, 5)).again).toBe(true);
    expect(judge(s, rolled(2, 9)).end).toBe(1);
    expect(judge(s, rolled(5, 9))).toMatchObject({ foul: 'wrong', respot: 9, end: 0 });
    expect(judge({ ...s, fouls: [2, 0] }, rolled(-1)).end).toBe(-1);
  });

  it('keeps every ball on the table or in a pocket', () => {
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const r = TABLE.roll([[430, 230]], 0, toShot(Math.cos(a), Math.sin(a), 1));
      for (const d of r.drops) expect(d.hole).toBeGreaterThanOrEqual(0);
    }
  });

  it('lets the computer find and sink a cut shot', async () => {
    const s = table(
      'eight',
      { 0: [400, 300], 3: [200, 150], 9: [800, 400], 8: [700, 100] },
      { groups: ['solids', 'stripes'] },
    );
    expect(plans(s.spots, s.spots[0]!, [3]).length).toBeGreaterThan(0);
    const m = await from(s);
    await m.move((await m.bot(0, 'hard'))!);
    expect(left(m.state.spots, 'solids')).toBe(0);
  });

  it('finishes a game between computers', async () => {
    const m = await play(game, { settings: { game: 'nine' } });
    await m.autoplay('easy', MOST_SHOTS);
    expect(m.result).not.toBeNull();
  });
});
