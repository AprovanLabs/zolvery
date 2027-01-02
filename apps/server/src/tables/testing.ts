// A small game and the steps of playing it, for tests of features around tables.
import { expect, vi } from 'vitest';
import { defineGame } from 'zolvery/guest';
import type { PeerEvent, Table } from 'zolvery/platform';
import { type Feature, PLAYERS } from '../core/app';
import type { Store } from '../core/store';
import type { arena } from '../matches/testing';

/** Players take turns. `again` keeps the turn, and `secret` is hidden from everyone. */
export const rally = defineGame({
  name: 'Rally',
  description: 'Take turns counting up.',
  seats: 2,
  setup: ({ seats }) => ({ n: Array<number>(seats).fill(0), turn: 0, secret: 'hidden-hand' }),
  turn: (s) => s.turn,
  moves: {
    go(s, _, { seat }) {
      s.n[seat]++;
      s.turn = (seat + 1) % s.n.length;
    },
    again(s, _, { seat }) {
      s.n[seat] += 0.25;
    },
  },
  view: (s, seat) => ({ n: s.n, mine: seat === null ? null : s.secret }),
  end: (s) => {
    const w = s.n.findIndex((n) => n >= 3);
    return w < 0 ? null : { winners: [w] };
  },
  bot: () => ['go'],
});

/** A real-time game that never ends by itself. */
export const live = defineGame({
  name: 'Live',
  seats: [2, 3],
  setup: ({ seats }) => ({ n: Array<number>(seats).fill(0) }),
  moves: {},
  realtime: { rate: 30, maxSteps: 3000, tick() {}, bot: () => 1 },
});

export function atTable(a: Awaited<ReturnType<typeof arena>>) {
  const open = async (who = 'ann', o: object = {}): Promise<Table> =>
    (await a.as(who)('/tables', { game: 'rally', pace: 'unhurried', ...o })).body;
  const act = (who: string, t: Table, action: string, o: object = {}) =>
    a.as(who)(`/tables/${t.id}/${action}`, o);
  const see = async (who: string | null, t: Table): Promise<Table> =>
    (await a.as(who)(`/tables/${t.id}`)).body;
  const move = async (who: string, t: Table, name = 'go') => {
    const now = (await see(who, t)).match!;
    const r = await a.as(who)(`/matches/${now.id}/moves`, {
      move: [name],
      seq: now.observation.seq,
    });
    if (!r.body.ok) throw new Error(JSON.stringify(r.body));
    return see(who, t);
  };
  const started = async (o: object = {}) =>
    (await act('bob', await open('ann', o), 'join')).body as Table;
  return { open, act, see, move, started };
}

/** Wraps a feature so a test can run its periodic work and its drains on demand. */
export function probed(f: Feature) {
  const jobs: (() => void | Promise<void>)[] = [];
  const drains: ((id: string) => Promise<void>)[] = [];
  const feature: Feature = {
    ...f,
    async setup(app) {
      const players = app.services.get(PLAYERS);
      const onDelete = players.onDelete;
      players.onDelete = (hook, o) => {
        if (o?.drain) drains.push(o.drain);
        onDelete(hook, o);
      };
      const every = app.every;
      app.every = (_, fn) => void jobs.push(fn);
      try {
        await f.setup(app);
      } finally {
        app.every = every;
        players.onDelete = onDelete;
      }
    },
  };
  return {
    feature,
    async sweep() {
      for (const job of jobs) await job();
    },
    async drain(id: string) {
      for (const d of drains) await d(id);
    },
  };
}

/** Runs `fn` once, just before the next transaction begins. */
export function beforeNextTx(store: Store, fn: () => Promise<unknown>) {
  const tx = store.tx;
  store.tx = async (work) => {
    store.tx = tx;
    await fn();
    return tx(work);
  };
}

export const count = async (store: Store, table: string) =>
  (await store.get<{ n: number }>(`SELECT count(*) AS n FROM ${table}`))!.n;

/** A device connected to a table, speaking for `who`. */
export function deviceAt(a: Awaited<ReturnType<typeof arena>>, who: string, t: Table, more = '') {
  const peer = `device-${who}-${Math.random().toString(36).slice(2)}`;
  const ws = new WebSocket(
    `${a.url.replace('http', 'ws')}/api/live?table=${t.id}&peer=${peer}${more}`,
    { headers: { cookie: a.cookies[who] } } as any,
  );
  let last: Table | undefined;
  const events: PeerEvent[] = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.peer) events.push(m.peer);
    else last = m;
  };
  const until = (ok: (t: Table) => boolean) =>
    vi.waitFor(
      () => {
        expect(last && ok(last)).toBe(true);
        return last!;
      },
      { timeout: 5000 },
    );
  const call = (action: string, o: object = {}) =>
    a.as(who)(`/tables/${t.id}/peer/${action}`, {
      match: last!.match!.id,
      term: last!.peers!.term,
      peer,
      ...o,
    });
  const event = () =>
    vi.waitFor(() => {
      expect(events.length).toBeGreaterThan(0);
      return events.shift()!;
    });
  const forward = (to: string, part: string) =>
    ws.send(JSON.stringify({ term: last!.peers!.term, to: a.ids[to], link: 'link-0001', part }));
  return { ws, until, call, event, events, forward };
}
