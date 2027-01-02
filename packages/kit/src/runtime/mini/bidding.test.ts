import { expect, it } from 'vitest';
import { defineGame } from '../../core';
import { type Mini, type MiniRoom, miniBid, miniRecap } from '../../mini';
import { bidRange } from '../../play/bidding';
import { directRules } from '../rules';
import { runMini } from './check';
import { describeMini, miniGaps, miniInputMove } from './describe';
import { layMini, miniRoom } from './layout';
import { miniFrame } from './play';

const game = defineGame({
  name: 'Bids',
  seats: 5,
  setup: () => ({ n: 0 }),
  turn: () => 0,
  moves: {
    go(s, _: unknown) {
      s.n++;
    },
  },
  end: () => null,
});
const names = ['Ann', 'Sam', 'Kim', 'Lee', 'Max'];

async function show(view: Mini['view'], room: MiniRoom = 'square') {
  const mini: Mini = { view };
  const rules = directRules(game, undefined, undefined, undefined, mini);
  const m = await rules.call('describe', {});
  const match = await rules.call('start', {
    seed: 'ab'.repeat(32),
    day: '2027-01-01',
    seats: names.map((name) => ({ name, bot: null })),
  });
  const shown = runMini(mini, match, match.state, 0, { room });
  const frame = miniFrame(m, match, 0, shown, {});
  const laid = layMini(frame, shown.setup!, miniRoom(undefined, room === 'watch'), {
    name: 'Bids',
    names,
    picker: true,
    opens: true,
    tool: { again: true, label: 'New game' },
  });
  expect(miniGaps(frame)).toEqual([]);
  if (room !== 'watch') expect(laid.tight).toBeUndefined();
  return { shown, actions: describeMini(frame, { names }).actions };
}

const bid = (n: number, s: string | null): [string, any] => ['go', [n, s]];

it('offers bids, with and without suits', async () => {
  const plain = await show((_, ctx) => ({
    a11y: 'Bidding',
    ...miniBid(ctx, { bids: bidRange(0, 13), bid, about: (n) => [`worth ${n * 10}`] }),
  }));
  expect(plain.actions).toHaveLength(14);
  expect(plain.actions[3]).toMatchObject({ label: 'Bid 3', move: ['go', [3, null]] });
  const suited = await show((_, ctx) => ({
    a11y: 'Bidding',
    ...miniBid(ctx, {
      bids: [61, 71, 81],
      bid,
      pass: ['go', 0],
      suits: ['S', 'H'],
      caption: () => '+2',
    }),
  }));
  expect(suited.actions.map((a) => a.label)).toContain('Bid 71 in hearts');
  expect(suited.actions.map((a) => a.label)).toContain('Pass');
});

it('fits many bids', async () => {
  const long = await show((_, ctx) => ({
    a11y: 'Bidding',
    ...miniBid(ctx, { bids: bidRange(60, 120), bid, pass: ['go', 0] }),
  }));
  const range = long.actions.find((a) => a.kind === 'range')!;
  expect(miniInputMove(long.shown, range, 75)).toEqual(['go', [75, null]]);
  for (const suits of [undefined, ['S', 'H'] as const])
    await show(
      (_, ctx) => ({
        a11y: 'Bidding',
        ...miniBid(ctx, { bids: bidRange(0, 20), bid, suits, near: 8, pass: ['go', 0] }),
      }),
      suits ? 'square' : 'watch',
    );
});

it('sums up a hand', async () => {
  const rows = names.map((_, seat) => ({ seat, values: [3, 2], change: seat - 2, total: 10 }));
  for (const room of ['square', 'watch'] as const) {
    const r = await show(
      (_, ctx) => miniRecap(ctx, { columns: ['Bid', 'Took'], rows, next: ['go', 1] }),
      room,
    );
    expect(r.actions[0].label).toBe('Next hand');
  }
  await show((_, ctx) =>
    miniRecap(ctx, {
      rows: [
        { seats: [0, 2], name: 'Us', change: 2 },
        { name: 'Them', change: -2 },
      ],
    }),
  );
});
