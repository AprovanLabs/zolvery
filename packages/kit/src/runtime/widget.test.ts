import { expect, it } from 'vitest';
import { defineGame } from '../core';
import type { Summarizer } from '../summary';
import type { Widget } from '../widget';
import { forfeit } from './host';
import type { Match } from './protocol';
import { directRules, RulesError } from './rules';
import { type SeatLook, seatWidget } from './widget';

type View = { n: number[]; turn: number[]; sees: number | null };
const game = defineGame({
  name: 'Count',
  seats: [2, 6],
  settings: { wide: { type: 'toggle', label: 'Wide', default: false } },
  setup: ({ seats }) => ({ n: Array<number>(seats).fill(0), turn: [0] }),
  turn: (s) => s.turn,
  moves: {
    go(s, _, { seat }) {
      s.n[seat]++;
      s.turn = [(seat + 1) % s.n.length];
    },
  },
  view: (s, seat) => ({ ...s, sees: seat }),
  end: (s) => (s.n.includes(2) ? { winners: [s.n.indexOf(2)] } : null),
});
const summary: Summarizer<View> = (v, { settings, result }) => ({
  scores: v.n,
  note: result ? 'Done' : undefined,
  board: {
    rows: 1,
    cols: settings.wide ? 12 : 3,
    cells: Array.from({ length: settings.wide ? 12 : 3 }, (_, i) =>
      i === 0 ? { piece: { seat: v.sees ?? 0, label: v.sees === null ? 'W' : `${v.sees}` } } : {},
    ),
  },
});
const widget: Widget<View> = {
  scored: true,
  order: 2,
  view: (v, { me }) => ({
    flip: me === 1,
    moves: v.sees === null ? [{ to: 99, move: ['go'] }] : [{ from: 0, to: 1, move: ['go'] }],
  }),
};

async function setup(seats = 2, w = widget, settings = {}) {
  const rules = directRules(game, summary, undefined, w);
  const m = await rules.call('describe', {});
  const match = await rules.call('start', {
    seed: 'ab'.repeat(32),
    day: '2026-01-01',
    seats: Array.from({ length: seats }, (_, i) => ({ name: `P${i}`, bot: null })),
    settings,
  });
  const look = (at: Match, me: number, o: Partial<SeatLook> = {}) =>
    seatWidget(rules, m, at, me, { held: null, cell: null, ...o });
  const go = async (at: Match) => {
    const r = await rules.call('move', { match: at, seat: at.turn[0], move: ['go'] });
    if (!r.ok) throw new Error(r.reason);
    return r.match;
  };
  return { rules, m, match, look, go };
}

it('shows any seat its own view, with that seat first', async () => {
  const { match, look, go } = await setup();
  const waiting = await look(match, 1, { setup: true });
  expect(waiting.seats).toEqual([1, 0]);
  expect(waiting.setup).toMatchObject({ order: 2, settings: {} });
  expect(waiting.frame).toMatchObject({ up: 1, taps: [], targets: [], over: false });
  expect(waiting.frame.sides[0].seat).toBe(1);
  expect(waiting.frame.board.cells[2]?.piece?.label).toBe('1');
  expect(waiting.stuck).toBe(false);

  const next = await go(match);
  const held = await look(next, 1, { cell: 2 });
  expect(held).toMatchObject({ held: 0, move: null });
  expect(held.setup).toBeUndefined();
  expect(held.frame).toMatchObject({ up: 0, held: 2, targets: [1], scores: [0, 1] });
  const moved = await look(next, 1, { held: 0, cell: 1 });
  expect(moved).toMatchObject({ held: null, move: ['go'] });
  expect((await look(next, 1, { held: 2, cell: 50 })).held).toBeNull();
  expect((await look(next, 0, { held: 0, cell: 1 })).move).toBeNull();
});

it('reads the end from each seat', async () => {
  const { match, look, go } = await setup();
  const end = await go(await go(await go(match)));
  expect((await look(end, 0)).frame).toMatchObject({ over: true, won: true, winner: 0 });
  const lost = (await look(end, 1)).frame;
  expect(lost).toMatchObject({ over: true, won: false, winner: 1, note: 'Done' });
  expect(lost.up).toBeUndefined();
  expect((await look(forfeit(match, 0), 1)).frame).toMatchObject({ won: true, winner: 0 });
});

it('keeps the seat to move among the sides shown', async () => {
  const { match, look, go } = await setup(6);
  const seen = await look(match, 1);
  expect(seen.seats).toEqual([1, 2, 3, 0]);
  expect(seen.frame.up).toBe(3);
  expect(seen.frame.scores).toHaveLength(4);
  const both = { ...(await go(match)), turn: [1, 3] };
  expect((await look(both, 3)).frame.up).toBe(0);
  expect((await look(forfeit(match, 0), 4)).frame).toMatchObject({ won: true, winner: 0 });
});

it('watches as a spectator, turned for the seat', async () => {
  const { match, look, go } = await setup();
  const next = await go(match);
  const seen = await look(next, 1, { watch: true, held: 0, cell: 1 });
  expect(seen).toMatchObject({ seats: [1, 0], held: null, move: null, stuck: false });
  expect(seen.frame).toMatchObject({ up: 0, taps: [], targets: [] });
  expect(seen.frame.board.cells[2]?.piece?.label).toBe('W');
});

it('says when a turn has no move and refuses what does not fit', async () => {
  const idle = await setup(2, { scored: true, view: () => ({}) });
  expect((await idle.look(idle.match, 0)).stuck).toBe(true);
  expect((await idle.look(idle.match, 1)).stuck).toBe(false);
  const given = await idle.look(idle.match, 0, { view: { n: [5, 6], turn: [0], sees: 0 } });
  expect(given.frame.scores).toEqual([5, 6]);
  await expect(idle.look(idle.match, 2)).rejects.toBeInstanceOf(RulesError);
  const wide = await setup(2, widget, { wide: true });
  await expect(wide.look(wide.match, 0)).rejects.toBeInstanceOf(RulesError);
  const bare = directRules(game);
  await expect(
    seatWidget(bare, idle.m, idle.match, 0, { held: null, cell: null }),
  ).rejects.toBeInstanceOf(RulesError);
});
