import { expect, it, vi } from 'vitest';
import { defineGame } from '../core';
import {
  checkReport,
  createChecker,
  createDeviceHost,
  type DeviceReport,
  type DeviceSetup,
  directRules,
  Mismatch,
  type PeerView,
  packSaved,
  proveEnd,
  readToGuest,
  resumeMatch,
  type Saved,
  type ToGuest,
} from './index';

const game = defineGame({
  name: 'Count',
  seats: 3,
  setup: ({ random }) => ({ n: 0, roll: random.int(0, 1000) }),
  turn: (s) => s.n % 3,
  moves: {
    go(s) {
      s.n++;
    },
  },
  end: (s) => (s.n >= 6 ? { winners: [2], label: 'Done' } : null),
  bot: () => ['go'],
});

const lap = defineGame({
  name: 'Lap',
  seats: 2,
  setup: () => ({ n: 0 }),
  turn: (s) => (s.n < 180 ? 1 : 0),
  moves: {
    go(s) {
      s.n++;
    },
  },
  end: (s) => (s.n > 180 ? { winners: [0] } : null),
  bot: () => ['go'],
});

const rules = directRules(game);
const setup: DeviceSetup = {
  day: '2026-01-01',
  settings: {},
  seats: [
    { name: 'A', bot: null },
    { name: 'B', bot: null },
    { name: 'C', bot: 'easy' },
  ],
};

async function table(checked = true, copies: unknown[] = []) {
  const saved = await resumeMatch(rules, setup, copies, checked);
  const sent: ToGuest[] = [];
  const seen: PeerView[] = [];
  const reports: DeviceReport[] = [];
  let last = saved;
  const h = createDeviceHost({
    rules,
    saved,
    checked,
    me: 0,
    botDelayMs: 0,
    fail: (e) => {
      throw e;
    },
    audience: () => [0, 1],
    show: (_, v) => seen.push(v),
    send: (_, m) => sent.push(readToGuest(JSON.stringify(m), 3)),
    changed: (s, r) => {
      last = s;
      reports.push(r);
    },
  });
  await h.join(0);
  expect(seen).toHaveLength(1);
  seen.length = 0;
  await h.open();
  await h.join(1);
  return { h, sent, seen, reports, last: () => last };
}

function checker(o: { saved?: Saved; floor?: number } = {}) {
  const show = vi.fn();
  const c = createChecker({ rules, setup, me: 1, show, ...o });
  const drain = async (sent: ToGuest[]) => {
    for (const m of sent.splice(0)) await c.take(m);
  };
  return { c, show, drain };
}

it('runs a match alone while another device checks every move', async () => {
  const t = await table();
  const { c, drain } = checker();
  await drain(t.sent);
  expect(c.saved!.match).toEqual(t.h.match);
  for (let i = 0; i < 2; i++) {
    await t.h.move(0, ['go'], t.h.match.seq);
    c.ask(['go']);
    await t.h.move(1, ['go'], t.h.match.seq);
    await drain(t.sent);
  }
  expect(c.saved!.match.result).toEqual({ winners: [2], label: 'Done' });
  expect(t.seen.at(-1)!.result).toEqual({ winners: [2], label: 'Done' });
  expect(t.reports.at(-1)).toEqual({
    seq: 6,
    turn: [],
    mover: 1,
    result: { winners: [2], label: 'Done' },
  });
  const save = packSaved(t.last(), true);
  const end = { seq: 6, result: { winners: [2], label: 'Done' } };
  expect((await proveEnd(rules, setup, save, end, null)).match.seq).toBe(6);
  await expect(
    proveEnd(rules, setup, save, { seq: 6, result: { winners: [0] } }, null),
  ).rejects.toThrow(Mismatch);
});

it('catches forged, illegal, and altered moves', async () => {
  const t = await table();
  const start = t.sent[0];
  const fresh = async () => {
    const k = checker();
    await k.c.take(start);
    return k.c;
  };
  const go = (seat: number) => ({ seat, move: ['go'] as ['go'] });
  await expect(
    (await fresh()).take({ t: 'moves', from: 0, moves: [go(2)], digest: null }),
  ).rejects.toThrow(Mismatch);
  await expect(
    (await fresh()).take({ t: 'moves', from: 0, moves: [go(0), go(1)], digest: null }),
  ).rejects.toThrow(/never made/);
  await expect(
    (await fresh()).take({ t: 'moves', from: 0, moves: [go(0)], digest: 'nope' }),
  ).rejects.toThrow(Mismatch);
  await expect((await fresh()).take({ t: 'view', seq: 1, turn: [1], state: {} })).rejects.toThrow(
    Mismatch,
  );
});

it('carries on from the furthest copy and holds a new host to shared history', async () => {
  const t = await table();
  const early = packSaved(t.last(), true);
  await t.h.move(0, ['go'], 0);
  const known = t.last();
  const next = await table(true, [early, 'junk', packSaved(known, true)]);
  expect(next.h.match).toEqual(known.match);
  expect((await resumeMatch(rules, setup, [early], true, known)).match).toEqual(known.match);
  const k = checker({ saved: known, floor: 1 });
  await k.drain(next.sent);
  expect(k.show).toHaveBeenCalledTimes(1);
  expect(k.c.saved!.match).toEqual(known.match);
  await next.h.move(1, ['go'], 1);
  const more = checker({ saved: known, floor: 1 });
  next.sent.length = 0;
  await next.h.join(1);
  await more.drain(next.sent);
  expect(more.c.saved!.match).toEqual(next.h.match);

  const other = await table();
  await expect(checker({ saved: known, floor: 1 }).drain([...other.sent])).rejects.toThrow(
    Mismatch,
  );
  await checker({ saved: known, floor: 0 }).drain([...other.sent]);
});

it('sends views and keeps the seed to itself when moves go unchecked', async () => {
  const t = await table(false);
  expect(t.sent[0]).toEqual({ t: 'start', at: 0 });
  for (let i = 0; i < 4; i++) await t.h.move(i % 2, ['go'], t.h.match.seq);
  expect(t.sent.at(-1)).toMatchObject({ t: 'end', seq: 6 });
  expect(JSON.stringify(t.sent)).not.toContain(t.h.match.seed);
  const back = await resumeMatch(rules, setup, [packSaved(t.last(), false)], false);
  expect(back.match).toEqual(t.h.match);
});

it('plays long runs of bot moves', async () => {
  const r = directRules(lap);
  const two = { ...setup, seats: [setup.seats[0], setup.seats[2]] };
  const h = createDeviceHost({
    rules: r,
    saved: await resumeMatch(r, two, [], true),
    checked: true,
    me: 0,
    botDelayMs: 0,
    fail: (e) => {
      throw e;
    },
    audience: () => [0],
    show() {},
    send() {},
    changed() {},
  });
  await h.open();
  expect(h.match.seq).toBe(180);
});

it('bounds reports', () => {
  expect(checkReport({ seq: 3, turn: [1], result: { winners: [0], forfeit: 1 } }, 2)).toEqual({
    seq: 3,
    turn: [],
    mover: null,
    result: { winners: [0] },
  });
  expect(() => checkReport({ seq: -1, turn: [] }, 2)).toThrow();
  expect(() => checkReport({ seq: 1, turn: [5] }, 2)).toThrow();
  expect(() => checkReport({ seq: 1, turn: [], result: { winners: [9] } }, 2)).toThrow();
});
