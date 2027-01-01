import { expect, it } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { directRules, forfeit, type Match, seatWidget, showMini } from 'zolvery/runtime';
import { boardCache, remembering, rememberingMini } from './boards';

const game = defineGame({
  name: 'Peek',
  seats: 2,
  setup: () => ({ n: 0 }),
  turn: () => [0, 1],
  moves: { go: (s) => void s.n++ },
  view: (_, seat) => ({ sees: seat === null ? 'W' : `${seat}` }),
});

it('remembers each seat and kind of view apart', async () => {
  let runs = 0;
  const rules = directRules(
    game,
    (v: { sees: string }) => ({ board: { rows: 1, cols: 1, cells: [{}] }, note: v.sees }),
    undefined,
    {
      view: (v: { sees: string }, { me }) => {
        runs++;
        return { note: `${me}${v.sees}`, moves: [{ to: 0, move: ['go'] }] };
      },
    },
  );
  const m = await rules.call('describe', {});
  const match = await rules.call('start', {
    seed: 'ab'.repeat(32),
    day: '2026-01-01',
    seats: [0, 1].map((i) => ({ name: `P${i}`, bot: null })),
  });
  const boards = boardCache(8);
  const note = async (me: number, watch = false, at: Match = match, key = 'v:1') =>
    (
      await seatWidget(remembering(rules, key, boards), m, at, me, {
        held: null,
        cell: null,
        watch,
      })
    ).frame;
  expect((await note(0)).note).toBe('00');
  expect((await note(1)).note).toBe('11');
  expect(await note(1, true)).toMatchObject({ note: '1W', taps: [] });
  expect(await note(1)).toMatchObject({ note: '11', taps: [0] });
  expect(runs).toBe(3);
  await note(1, false, match, 'v:2');
  expect(runs).toBe(4);
  await note(1, false, { ...forfeit(match, 0), seq: match.seq });
  expect(runs).toBe(5);
  const bare = directRules(game);
  expect(remembering(bare, 'v', boards)).toBe(bare);
});

it('tells apart matches that share a seed and move number', async () => {
  const rules = directRules(game, undefined, undefined, undefined, {
    view: (_, { seats }) => ({
      prompt: `${seats} seats`,
      parts: [],
    }),
  });
  const m = await rules.call('describe', {});
  const match = await rules.call('start', {
    seed: 'ab'.repeat(32),
    day: '2026-01-01',
    seats: [0, 1].map((i) => ({ name: `P${i}`, bot: null })),
  });
  const kept = rememberingMini(rules, 'v', boardCache(8));
  expect((await showMini(kept, m, match, 0, { setup: true })).prompt).toBe('2 seats');
  const more = { ...match, seats: [...match.seats, { name: 'P2', bot: null }] };
  expect((await showMini(kept, m, more, 0)).prompt).toBe('3 seats');
});
