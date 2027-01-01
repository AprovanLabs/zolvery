import { expect, it, vi } from 'vitest';
import { defineGame } from '../core';
import {
  CARRY_ON,
  createDeviceHost,
  createPeerHost,
  directRules,
  joinMessages,
  type Match,
  MOVED_ON,
  type PeerView,
  packSaved,
  readSaved,
  readToGuest,
  readToHost,
  type Saved,
  splitMessage,
} from './index';

const game = defineGame({
  name: 'Count',
  seats: 3,
  setup: () => ({ n: 0, hands: ['a', 'b', 'c'] }),
  turn: (s) => s.n % 3,
  moves: {
    go(s) {
      s.n++;
    },
  },
  view: (s, seat) => ({ n: s.n, hand: seat === null ? null : s.hands[seat] }),
  end: (s) => (s.n >= 6 ? { winners: [0] } : null),
  bot: () => ['go'],
});

async function host(commit = vi.fn(async (..._: unknown[]) => {})) {
  const rules = directRules(game);
  const match: Match = await rules.call('start', {
    seed: 'ab'.repeat(32),
    day: '2026-01-01',
    seats: [
      { name: 'A', bot: null },
      { name: 'B', bot: null },
      { name: 'C', bot: 'easy' },
    ],
  });
  const seen: [number, PeerView][] = [];
  const fail = vi.fn();
  const h = createPeerHost({
    rules,
    match,
    commit,
    fail,
    botDelayMs: 0,
    audience: () => [0, 1],
    show: (s, v) => seen.push([s, v]),
  });
  return { h, seen, fail, commit };
}

it('shows each seat its own view and leaves the end to the referee', async () => {
  const { h, seen, commit } = await host();
  expect(await h.move(1, ['go'], 0)).toMatchObject({ ok: false });
  expect(await h.move(0, ['go'], 0)).toEqual({ ok: true });
  expect(await h.move(0, ['go'], 0)).toEqual({ ok: true });
  expect(await h.move(0, ['other'], 0)).toEqual({ ok: false, reason: MOVED_ON });
  expect(seen).toEqual([
    [0, { seq: 1, turn: [1], state: { n: 1, hand: 'a' } }],
    [1, { seq: 1, turn: [1], state: { n: 1, hand: 'b' } }],
  ]);
  await h.move(1, ['go'], 1);
  expect(h.seq).toBe(3);
  await h.move(0, ['go'], 3);
  await h.move(1, ['go'], 4);
  expect(commit).toHaveBeenCalledTimes(4);
  expect(Math.max(...seen.map(([, v]) => v.seq))).toBe(5);
});

const picks = defineGame({
  name: 'Picks',
  seats: 3,
  setup: () => ({ picked: [0, 0, 0], turn: 2 }),
  turn: (s) => (s.picked.includes(0) ? [0, 1, 2].filter((i) => !s.picked[i]) : s.turn),
  moves: {
    pick(s, n: number, { seat }) {
      s.picked[seat] = n;
    },
    lead(s, _, { seat }) {
      s.turn = (seat + 1) % 3;
    },
  },
  bot: (s, { seat }) => {
    if (s.picked[seat]) return ['lead'];
    return ['pick', 1];
  },
});

it('accepts moves that seats send at the same time', async () => {
  const rules = directRules(picks);
  const match: Match = await rules.call('start', {
    seed: 'ab'.repeat(32),
    day: '2026-01-01',
    seats: [
      { name: 'A', bot: null },
      { name: 'B', bot: null },
      { name: 'C', bot: 'easy' },
    ],
  });
  const commit = vi.fn(async (..._: unknown[]) => {});
  const h = createPeerHost({
    rules,
    match,
    commit,
    fail: vi.fn(),
    botDelayMs: 0,
    audience: () => [],
    show: () => {},
  });
  const both = await Promise.all([h.move(0, ['pick', 1], 0), h.move(1, ['pick', 2], 0)]);
  expect(both).toEqual([{ ok: true }, { ok: true }]);
  expect(commit.mock.calls[1].slice(0, 3)).toEqual([1, ['pick', 2], 2]);
  // The bot picked beside them and then led.
  expect(h.seq).toBe(4);
  expect(await h.move(1, ['pick', 2], 0)).toEqual({ ok: true });
  expect(await h.move(1, ['pick', 3], 0)).toEqual({ ok: false, reason: MOVED_ON });
});

it('gives up when the referee disagrees', async () => {
  const { h, fail } = await host(
    vi.fn(async () => {
      throw new Error('no');
    }),
  );
  await h.move(0, ['go'], 0);
  await vi.waitFor(() => expect(fail).toHaveBeenCalled());
  expect((await h.move(1, ['go'], 1)).ok).toBe(false);
});

it('validates every message', () => {
  const j = JSON.stringify;
  expect(readToHost(j({ t: 'move', id: 1, seq: 0, move: ['go'], seat: 2 }))).toEqual({
    t: 'move',
    id: 1,
    seq: 0,
    move: ['go'],
  });
  for (const bad of ['x', '[]', j({ t: 'view' }), j({ t: 'move', id: -1, seq: 0, move: ['go'] })])
    expect(() => readToHost(bad)).toThrow();
  expect(() => readToHost(j({ t: 'move', id: 1, seq: 0, move: [5] }))).toThrow();
  expect(readToGuest(j({ t: 'view', seq: 1, turn: [0], state: 1, result: {} }), 2)).toEqual({
    t: 'view',
    seq: 1,
    turn: [0],
    state: 1,
  });
  expect(() => readToGuest(j({ t: 'view', seq: 1, turn: [2], state: 1 }), 2)).toThrow();
  expect(() => readToGuest(j({ t: 'view', seq: 1, turn: [0] }), 2)).toThrow();
  expect(() =>
    readToGuest(j({ t: 'reply', id: 1, ok: false, reason: 'x'.repeat(500) }), 2),
  ).toThrow();
});

it('carries long messages in pieces', () => {
  const text = `${'x'.repeat(16383)}😀${'y'.repeat(40000)}`;
  const join = joinMessages();
  expect(splitMessage(text).map(join).at(-1)).toBe(text);
  expect(() => joinMessages(3)('.abcd')).toThrow();
  expect(() => joinMessages()(new ArrayBuffer(2))).toThrow();
});

it('carries on only when the referee asks', async () => {
  const rules = directRules(
    defineGame({
      name: 'Wait',
      seats: 2,
      setup: () => ({ n: 0 }),
      turn: (s) => s.n % 2,
      moves: {
        go(s: { n: number }) {
          s.n++;
        },
      },
      view: (s: { n: number }) => s,
      carryOn: {
        play(s: { n: number }) {
          s.n++;
        },
      },
    }),
  );
  const setup = {
    day: '2026-01-01',
    settings: {},
    seats: [
      { name: 'A', bot: null },
      { name: 'B', bot: null },
    ],
  };
  const match: Match = await rules.call('start', { ...setup, seed: 'ab'.repeat(32) });
  const past: [string] = [CARRY_ON];
  expect(() => readToHost(JSON.stringify({ t: 'move', id: 1, seq: 0, move: past }))).toThrow();
  const commit = vi.fn(async (..._: unknown[]) => {});
  const shared = { rules, fail: vi.fn(), audience: () => [0], show: () => {} };
  const h = createPeerHost({ ...shared, match, commit });
  await expect(h.move(1, past, 0)).rejects.toThrow();
  expect(await h.move(1, past, 0, 7)).toEqual({ ok: true });
  expect(commit).toHaveBeenCalledWith(1, past, 0, 7);
  expect(await h.move(1, past, 0, 8)).toEqual({ ok: false, reason: MOVED_ON });
  expect(await h.move(0, ['go'], 0)).toEqual({ ok: false, reason: MOVED_ON });

  let saved: Saved = { match, log: [] };
  const d = createDeviceHost({
    ...shared,
    saved,
    checked: false,
    me: 0,
    send: () => {},
    changed: (s) => {
      saved = s;
    },
  });
  expect(await d.move(1, past, 0, 9)).toEqual({ ok: true });
  expect(readSaved(JSON.parse(packSaved(saved, false)), setup).log).toEqual([
    { seat: 1, move: past },
  ]);
});
