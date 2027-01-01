import { afterEach, beforeEach, expect, it } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { type Table, TERMS_VERSION } from 'zolvery/platform';
import { PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { insertRows } from '../core/store';
import { MATCHES } from '../matches/service';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import tables from '.';
import { keptLeases } from './devices';
import { TABLES, type TableEvent } from './events';
import { INVITE_LIMITS } from './invites';
import { TABLE_LIMITS } from './service';
import { atTable, beforeNextTx, count, probed, rally } from './testing';

const trio = defineGame({ ...rally, seats: [2, 3] } as any);
const people = ['ann', 'bob', 'cy', 'dee', 'eve', 'fay'];

let a: Awaited<ReturnType<typeof arena>>;
let t: ReturnType<typeof atTable>;
let probe: ReturnType<typeof probed>;
const saved = {
  tables: { ...TABLE_LIMITS },
  invites: { ...INVITE_LIMITS },
  db: { ...BUDGET.db },
  guests: { ...BUDGET.guests },
  devices: { ...BUDGET.devices },
};
beforeEach(async () => {
  probe = probed(tables);
  a = await arena({ rally, trio, other: trio, third: trio }, people, [probe.feature, moderation]);
  t = atTable(a);
});
afterEach(async () => {
  Object.assign(TABLE_LIMITS, saved.tables);
  Object.assign(INVITE_LIMITS, saved.invites);
  Object.assign(BUDGET.db, saved.db);
  Object.assign(BUDGET.guests, saved.guests);
  Object.assign(BUDGET.devices, saved.devices);
  await a.close();
});

const store = () => a.app.store;
const matches = () => a.app.services.get(MATCHES);
const players = () => a.app.services.get(PLAYERS);
const live = (who: string, game = 'trio') => t.open(who, { game, pace: 'live' });
const statuses = (rs: { status: number }[]) => rs.map((r) => r.status).sort();
const seats = async (x: Table) =>
  (
    await store().all<{ player: string }>(
      'SELECT player FROM table_players WHERE tbl = ? ORDER BY pos',
      x.id,
    )
  ).map((r) => r.player);

/** Tables written straight to the store, each hosted by `host`. */
async function seed(n: number, o: { game?: string; host?: string; touched?: number } = {}) {
  const host = o.host ?? a.ids.ann;
  const ids = Array.from({ length: n }, (_, i) => `seed${String(i).padStart(4, '0')}`);
  await insertRows(
    store(),
    'tables',
    ids.map((id) => ({
      id,
      game: o.game ?? 'trio',
      host,
      settings: '{}',
      touched: o.touched ?? Date.now(),
      casual: 1,
    })),
  );
  await insertRows(
    store(),
    'table_players',
    ids.map((tbl) => ({ tbl, player: host, pos: 0, ready: 1 })),
  );
  return ids;
}

it('fills the last seats once when many join together', async () => {
  const x = await live('ann');
  const rs = await Promise.all(people.slice(1).map((p) => t.act(p, x, 'join')));
  expect(statuses(rs)).toEqual([200, 200, 409, 409, 409]);
  const now = await t.see('ann', x);
  expect(now.status).toBe('playing');
  const r = (await matches().get(now.match!.id))!;
  expect(r.seats.map((s) => s.player).sort()).toEqual((await seats(x)).sort());
  expect(await store().all("SELECT id FROM matches WHERE status = 'open'")).toHaveLength(1);
});

it('keeps one host among those seated while players come and go', async () => {
  const x = await live('ann');
  await t.act('bob', x, 'join');
  await Promise.all([
    t.act('ann', x, 'leave'),
    t.act('cy', x, 'join'),
    t.act('bob', x, 'leave'),
    t.act('dee', x, 'join'),
    t.act('cy', x, 'leave'),
    t.act('eve', x, 'join'),
  ]);
  const row = await store().get<{ host: string; match: string | null }>(
    'SELECT host, match FROM tables WHERE id = ?',
    x.id,
  );
  const left = await seats(x);
  if (!row) return expect(left).toEqual([]);
  expect(left).toContain(row.host);
  expect(left).not.toContain(a.ids.ann);
  expect(left).not.toContain(a.ids.bob);
});

it('decides again when someone is removed while another joins', async () => {
  const x = await live('ann');
  await t.act('bob', x, 'join');
  beforeNextTx(store(), () => players().setHidden(a.ids.bob, true));
  const r = await t.act('cy', x, 'join');
  expect(r.status).toBe(200);
  expect(await seats(x)).toEqual([a.ids.ann, a.ids.cy]);
  expect(r.body.status).toBe('waiting');
});

it('refuses a seat to someone blocked while joining', async () => {
  const x = await live('ann');
  beforeNextTx(store(), () => a.as('ann')(`/blocks/${a.ids.bob}`, { blocked: true }));
  expect((await t.act('bob', x, 'join')).status).toBe(403);
  expect(await seats(x)).toEqual([a.ids.ann]);
});

it('closes a match made for a player who was removed meanwhile', async () => {
  const x = await live('ann');
  await t.act('bob', x, 'join');
  const m = matches();
  const create = m.create;
  let made = '';
  m.create = async (o) => {
    const r = await create(o);
    made = r.id;
    await players().setHidden(a.ids.bob, true);
    return r;
  };
  expect((await t.act('ann', x, 'start')).status).toBe(409);
  expect((await m.get(made))!.status).toBe('closed');
  expect(await seats(x)).toEqual([a.ids.ann]);
  expect((await t.see('ann', x)).status).toBe('waiting');
});

it('keeps one report per reporter when reports arrive together', async () => {
  const x = await live('ann');
  await t.act('bob', x, 'join');
  const report = (who: string) =>
    a.as(who)('/reports', { target: { kind: 'player', player: a.ids.bob }, reason: 'spam' });
  const rs = await Promise.all([
    report('ann'),
    report('ann'),
    report('cy'),
    report('cy'),
    t.act('cy', x, 'join'),
  ]);
  expect(statuses(rs)).toEqual([200, 200, 200, 200, 200]);
  expect(await count(store(), 'mod_reports')).toBe(2);
  expect((await a.as('mod')('/moderation')).body.cases).toMatchObject([{ count: 2 }]);
});

it('opens one table when asked twice at once', async () => {
  const [one, two] = await Promise.all([live('ann'), live('ann')]);
  expect(two.id).toBe(one.id);
  expect(await count(store(), 'tables')).toBe(1);
});

it('leaves alone a table someone joined while its host opened again', async () => {
  const x = await live('ann');
  beforeNextTx(store(), () =>
    store().run(
      'INSERT INTO table_players (tbl, player, pos, ready) VALUES (?, ?, 1, 1)',
      x.id,
      a.ids.bob,
    ),
  );
  const y = await t.open('ann', { game: 'trio', pace: 'unhurried' });
  expect(y.id).not.toBe(x.id);
  expect((await t.see('ann', x)).pace).toBeUndefined();
});

it('holds the limit on tables when one player joins several at once', async () => {
  TABLE_LIMITS.perPlayer = 2;
  const open = await Promise.all(['ann', 'bob', 'cy', 'dee'].map((p) => live(p)));
  const rs = await Promise.all([
    ...open.map((x) => t.act('eve', x, 'join')),
    a.as('eve')('/tables', { game: 'other' }),
  ]);
  expect(statuses(rs)).toEqual([200, 200, 409, 409, 409]);
  expect((await a.as('eve')('/tables')).body).toHaveLength(2);
});

it('holds the limit on tables guests host', async () => {
  BUDGET.guests.hosted = 2;
  const rs = await Promise.all(
    ['Gus', 'Hal', 'Ida', 'Jon'].map((name) =>
      a.as(null)('/tables/guest', { game: 'rally', name, terms: TERMS_VERSION }),
    ),
  );
  expect(statuses(rs)).toEqual([200, 200, 503, 503]);
  expect(await count(store(), 'tables')).toBe(2);
});

it('holds the limit on invitations waiting for one player', async () => {
  INVITE_LIMITS.perPlayer = 1;
  matches().partners = async () => [a.ids.eve];
  const hosts = ['ann', 'bob', 'cy'];
  const open = await Promise.all(hosts.map((p) => live(p)));
  const rs = await Promise.all(
    hosts.map((p, i) => t.act(p, open[i], 'invite', { player: a.ids.eve })),
  );
  expect(statuses(rs)).toEqual([200, 409, 409]);
  expect(await count(store(), 'table_invites')).toBe(1);
});

it('tells listeners one event at a time, in order', async () => {
  const service = a.app.services.get(TABLES);
  const heard: TableEvent['kind'][] = [];
  let busy = false;
  service.on(async (e) => {
    expect(busy).toBe(false);
    busy = true;
    await new Promise((r) => setTimeout(r, e.kind === 'joined' ? 30 : 1));
    heard.push(e.kind);
    busy = false;
  });
  await t.started();
  await service.told();
  expect(heard).toEqual(['joined', 'started']);
});

it('sweeps idle tables in batches and keeps the rest', async () => {
  TABLE_LIMITS.batch = 4;
  const old = Date.now() - TABLE_LIMITS.idleMs - 1000;
  const ids = await seed(11, { touched: old });
  // Unhurried tables last longer, and fill whole pages between idle ones.
  await store().run('UPDATE tables SET unhurried = 1 WHERE id IN (?)', ids.slice(2, 7));
  const fresh = await live('bob');
  await probe.sweep();
  const left = (await store().all<{ id: string }>('SELECT id FROM tables')).map((r) => r.id);
  expect(left.sort()).toEqual([...ids.slice(2, 7), fresh.id].sort());
});

it('spares a table touched while it was being swept', async () => {
  const [id] = await seed(1, { touched: 0 });
  const tx = store().tx;
  store().tx = async (work) => {
    await store().run('UPDATE tables SET touched = ? WHERE id = ?', Date.now(), id);
    return tx(work);
  };
  await probe.sweep();
  store().tx = tx;
  expect(await count(store(), 'tables')).toBe(1);
});

it('unmarks tables whose guest hosts made accounts, across pages', async () => {
  BUDGET.db.batchRows = 3;
  await seed(8);
  await store().run('UPDATE tables SET guest_host = 1');
  await probe.sweep();
  expect(await store().all('SELECT id FROM tables WHERE guest_host = 1')).toEqual([]);
});

it('removes many tables of a deleted game, and finishes after an interruption', async () => {
  TABLE_LIMITS.batch = 4;
  await seed(11);
  const kept = await live('bob', 'other');
  await store().tx(() => matches().drop('trio'));
  expect(await store().all('SELECT id FROM tables')).toEqual([{ id: kept.id }]);
  expect(await count(store(), 'dropped_games')).toBe(0);

  await seed(9);
  await store().run("INSERT INTO dropped_games (game) VALUES ('trio')");
  await probe.sweep();
  expect(await store().all('SELECT id FROM tables')).toEqual([{ id: kept.id }]);
  expect(await count(store(), 'dropped_games')).toBe(0);
});

it('clears the tables and invitations of a deleted player in stages', async () => {
  BUDGET.db.batchRows = 3;
  TABLE_LIMITS.batch = 3;
  const ids = await seed(8, { host: a.ids.dee });
  await insertRows(
    store(),
    'table_invites',
    ids.flatMap((tbl, i) => [
      { tbl, player: i % 2 ? a.ids.ann : a.ids.cy, sender: i % 2 ? a.ids.bob : a.ids.ann, at: 1 },
    ]),
  );
  const x = await live('ann');
  await t.act('bob', x, 'join');
  await probe.drain(a.ids.ann);
  await probe.drain(a.ids.ann);
  expect(await count(store(), 'table_invites')).toBe(0);
  expect((await t.see('bob', x)).host).toBe(a.ids.bob);
});

it('bounds saved copies and forgets old disputes in batches', async () => {
  BUDGET.db.batchRows = 3;
  const [tbl] = await seed(1);
  const kept = keptLeases(store());
  const ids = Array.from({ length: 8 }, (_, i) => `m${i}`);
  for (const [i, id] of ids.entries()) {
    await kept.add(id, tbl, 1);
    await kept.keep(id, 1, 'xxxx', i + 1);
  }
  BUDGET.devices.savedBytes = 8;
  await kept.keep('m7', 2, 'xxxx', 100);
  expect(
    await store().all('SELECT match FROM table_leases WHERE save IS NOT NULL ORDER BY match'),
  ).toEqual([{ match: 'm6' }, { match: 'm7' }]);

  for (const id of ids) await kept.dispute(id);
  await store().run("UPDATE tables SET match = 'm3' WHERE id = ?", tbl);
  await kept.tidy();
  expect(await store().all('SELECT match FROM table_leases')).toEqual([{ match: 'm3' }]);
});
