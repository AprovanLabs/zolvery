import { describe, expect, it } from 'vitest';
import { type Point, type Roll, replays, toShot } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import {
  blank,
  EACH,
  first,
  judge,
  left,
  lineY,
  MOST,
  POCKETS,
  QUEEN,
  type State,
  sunk,
  TABLE,
  TRICKS,
  TRIES,
  tiebreak,
} from './rules';
import summary from './summary';

const A = first(0);
const B = first(1);

/** A board holding only the discs given. */
function board(discs: Record<number, Point>, more: Partial<State> = {}): State {
  const spots = blank();
  for (const [n, p] of Object.entries(discs)) spots[Number(n)] = p;
  return {
    spots,
    turn: 0,
    queen: null,
    cover: false,
    shots: [2, 2],
    fouls: [0, 0],
    solo: null,
    winner: null,
    why: '',
    over: false,
    replays: replays(),
    ...more,
  };
}
const from = (s: State) => play<typeof game>({ ...game, setup: () => s }, { seats: 2 });

// A straight line from x = 360 on the bottom baseline into the top left pocket.
const M = POCKETS[0].at;
const on = (k: number): Point => [360 + (M[0] - 360) * k, lineY(0) + (M[1] - lineY(0)) * k];
const LINE = { ...toShot(M[0] - 360, M[1] - lineY(0), 0.6), at: 360 };
const TAP = toShot(0, -1, 0.1);

const rolled = (s: State, ...dropped: number[]): Roll => ({
  spots: s.spots.map((p, i) => (dropped.includes(i) ? null : p)),
  first: -1,
  hits: [],
  drops: dropped.map((body) => ({ body, hole: 0, zone: -1, t: 1, at: M })),
  time: 2,
  cost: 0,
});

describe('flicking discs', () => {
  it('sets out six discs a side around the queen', async () => {
    const m = await play(game, { seats: 2 });
    const { spots } = m.state;
    expect([left(spots, 0), left(spots, 1)]).toEqual([EACH, EACH]);
    expect(spots[QUEEN]).toEqual([350, 350]);
    spots.forEach((p, i) => {
      expect(TABLE.free(spots, p!, i)).toBe(true);
    });
    expect(m.manifest.shared).toBe(true);
    expect((await m.summary(summary))?.scores).toEqual([0, 0]);
  });

  it('refuses bad flicks and passes the turn on a miss', async () => {
    const m = await play(game, { seats: 2 });
    expect(await m.refused(['flick', 'hard'])).toMatch(/Aim/);
    expect(await m.refused(['flick', { ...TAP, at: 20 }])).toMatch(/baseline/);
    await m.move(['flick', { ...TAP, at: 200 }]);
    expect(m.state.replays.recent[0].from[0]).toEqual([200, lineY(0)]);
    expect(m.turn).toEqual([1]);
    expect(m.state.spots[0]).toEqual([350, lineY(1)]);
  });

  it('flicks again after pocketing a disc', async () => {
    const m = await from(board({ [A]: on(0.6), [A + 1]: [600, 300], [QUEEN]: [500, 200] }));
    await m.move(['flick', LINE]);
    expect(m.state.spots[A]).toBeNull();
    expect(m.turn).toEqual([0]);
  });

  it('keeps the queen only when it is covered', async () => {
    const m = await from(board({ [QUEEN]: on(0.6), [A]: [600, 300], [B]: [500, 200] }));
    await m.move(['flick', LINE]);
    expect(m.state.cover).toBe(true);
    expect(m.turn).toEqual([0]);
    await m.move(['flick', toShot(0, 1, 0.1)]);
    expect(m.state.spots[QUEEN]).toEqual([350, 350]);
    expect(m.turn).toEqual([1]);

    const s = board({ [A]: [100, 300], [A + 1]: [200, 300], [B]: [600, 300] }, { cover: true });
    expect(judge(s, rolled(s, A))).toMatchObject({ queen: 0, news: 'kept', again: true });
    const t = board({ [A]: [100, 300], [A + 1]: [200, 300], [QUEEN]: [600, 300] });
    expect(judge(t, rolled(t, A, QUEEN)).queen).toBe(0);
  });

  it('returns a disc after a foul', async () => {
    const m = await from(board({ [A]: [600, 300], [QUEEN]: [500, 200], [B]: [200, lineY(0)] }));
    expect(await m.refused(['flick', { ...TAP, at: 210 }])).toMatch(/taken/);
    await m.move(['flick', LINE]);
    expect(m.state.replays.recent[0].foul).toBe(true);
    expect(left(m.state.spots, 0)).toBe(2);
    expect(m.state.fouls).toEqual([1, 0]);
    expect(m.turn).toEqual([1]);
  });

  it('ends only once the queen is covered', async () => {
    const s = board({ [A]: on(0.6), [QUEEN]: [500, 200], [B]: [600, 300] });
    const o = judge(s, rolled(s, A));
    expect(o).toMatchObject({ early: true, again: false, winner: null, back: [A] });
    expect(judge(s, rolled(s, B))).toMatchObject({ early: true, back: [B] });

    const m = await from(board({ [A]: on(0.6), [B]: [600, 300] }, { queen: 1 }));
    await m.move(['flick', LINE]);
    expect(m.result?.winners).toEqual([0]);
  });

  it('breaks ties when the flicks run out', async () => {
    const s = board(
      { [A]: [100, 100], [QUEEN]: [350, 350], [B]: [400, 300] },
      { shots: [MOST - 1, MOST] },
    );
    expect(tiebreak(s).winner).toBe(0);
    expect(tiebreak({ ...s, fouls: [1, 0] }).winner).toBe(1);
    expect(tiebreak({ ...s, fouls: [1, 0], queen: 0 }).winner).toBe(0);
    const m = await from(s);
    await m.move(['flick', TAP]);
    expect(m.result?.winners).toEqual([0]);
    expect((await m.summary(summary))?.note).toMatch(/Tie broken/);
  });

  it('lets the computer pocket a disc', async () => {
    const m = await from(
      board({ [A]: [220, 260], [A + 1]: [600, 450], [B]: [500, 150] }, { queen: 0 }),
    );
    await m.move((await m.bot(0, 'hard'))!);
    expect(sunk(m.state.spots, 0)).toBe(EACH - 1);
  });

  it('plays a few flicks between computers', async () => {
    const m = await play(game, { seats: 2 });
    for (let i = 0; i < 4; i++) await m.move((await m.bot())!);
    expect(m.state.replays.count).toBe(4);
  });

  it('scores solo trick shots', async () => {
    const m = await play(game, { seats: 1, daily: true });
    expect(m.state.solo!.tricks.map((t) => t.kind)).toEqual([
      'straight',
      'cut',
      'gap',
      'pair',
      'bank',
    ]);
    await m.move((await m.bot(0, 'hard'))!);
    expect(m.state.solo!.points).toBe(TRIES);
    for (let i = 1; i < TRICKS * TRIES - TRIES + 1; i++)
      await m.move(['flick', toShot(0, 1, 0.05)]);
    expect(m.result?.label).toBe('3 of 15 points');
    expect((await m.summary(summary))?.scores).toEqual([3]);
  });
});
