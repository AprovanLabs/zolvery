import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { type Action, type Actor, can, GUESTS, type Table, TERMS_VERSION } from 'zolvery/platform';
import { refuseName } from '../auth/names';
import { GUEST_MS } from '../auth/players';
import { cookieFrom, rewrite, signInFrom } from '../auth/testing';
import { GUEST_PLAYERS, PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { MATCHES } from '../matches/service';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import tables from '.';
import { PEER_TIMING } from './peers';

const race = defineGame({
  name: 'Race',
  seats: [2, 3],
  setup: ({ seats }) => ({ n: Array<number>(seats).fill(0), turn: 0 }),
  turn: (s) => s.turn,
  moves: {
    go(s, _, { seat }) {
      s.n[seat]++;
      s.turn = (seat + 1) % s.n.length;
    },
  },
  end: (s) => {
    const w = s.n.findIndex((n) => n >= 1);
    return w < 0 ? null : { winners: [w] };
  },
  boards: { wins: { title: 'Wins', keep: 'sum', when: (_, f) => f.won, score: () => 1 } },
});
const duel = defineGame({ ...race, seats: 2 } as any);

let a: Awaited<ReturnType<typeof arena>>;
const limits = { ...BUDGET.guests };
const timing = { ...PEER_TIMING };
beforeEach(async () => {
  a = await arena({ race, duel }, ['ann', 'bob'], [tables, moderation]);
});
afterEach(async () => {
  Object.assign(BUDGET.guests, limits);
  Object.assign(PEER_TIMING, timing);
  vi.useRealTimers();
  await a.close();
});

const open = async (who = 'ann', game = 'race', o: object = {}): Promise<Table> =>
  (await a.as(who)('/tables', { game, ...o })).body;
const act = (who: string, t: Table, action: string, o: object = {}) =>
  a.as(who)(`/tables/${t.id}/${action}`, o);
const see = async (who: string | null, t: Table): Promise<Table> =>
  (await a.as(who)(`/tables/${t.id}`)).body;
const finish = async (t: Table): Promise<Table> => {
  const now = await see('ann', t);
  const r = await a.as('ann')(`/matches/${now.match!.id}/moves`, { move: ['go'], seq: 0 });
  expect(r.body.ok).toBe(true);
  return see('ann', t);
};
const ask = (t: Table, name: unknown, terms: unknown = TERMS_VERSION) =>
  fetch(`${a.url}/api/tables/${t.id}/guest`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name, terms }),
  });
async function guest(t: Table, name = 'Gus', key = name): Promise<Table> {
  const res = await ask(t, name);
  const body = await res.json();
  expect(res.status, JSON.stringify(body)).toBe(200);
  a.cookies[key] = cookieFrom(res, 'session')!;
  a.ids[key] = (await a.as(key)('/session')).body.actor.id;
  return body;
}
const upgrade = async (key: string, code: string) => {
  const r = await signInFrom(a, code, a.cookies[key], '/table/x');
  a.cookies[key] = r.cookie;
  return r.to;
};
const casual = (key: string) => a.as(key)(`/players/${a.ids[key]}/matches?casual=1`);
const guests = async () =>
  (await a.app.store.get<{ n: number }>(
    'SELECT count(*) AS n FROM players WHERE guest IS NOT NULL',
  ))!.n;

it('lets guests do only what the allowlist names', () => {
  const g: Actor = { id: 'g', name: 'G', maker: false, moderator: false, guest: { until: 1 } };
  const closed: Action[] = ['game.rank', 'table.open', 'table.host', 'vote.cast', 'invite.accept'];
  for (const x of ['table.invite', 'table.direct', 'game.rank'] as Action[])
    expect(can(g, x, { ownerId: 'g', casual: true, unhurried: true })).toBe(false);
  for (const x of ['table.open', 'table.host'] as Action[]) {
    expect(can(g, x, { ownerId: 'g', casual: true, unhurried: true })).toBe(true);
    expect(can(g, x, { ownerId: 'g', casual: false, unhurried: true })).toBe(false);
  }
  for (const x of [...closed, 'game.report', 'account.rename', 'game.create'] as Action[])
    expect([x, can({ ...g, maker: true }, x, { ownerId: 'g', casual: true })]).toEqual([x, false]);
  expect(can(g, 'table.join')).toBe(false);
  expect(can(g, 'table.join', { casual: true })).toBe(true);
  expect(can({ ...g, hidden: true }, 'table.join', { casual: true })).toBe(false);
  expect(GUESTS).not.toContain('game.rank');
});

it('seats a guest who gives a name and accepts the terms', async () => {
  const t = await open();
  expect(t.guests).toBe(true);
  expect((await ask(t, 'x')).status).toBe(400);
  expect((await ask(t, 'Gus', 0)).status).toBe(409);
  expect((await ask(t, 'Gus', null)).status).toBe(400);
  expect((await ask(t, 'ann')).status).toBe(409);
  expect(await guests()).toBe(0);

  const seated = await guest(t);
  expect(seated.players[1]).toMatchObject({ id: a.ids.Gus, name: 'Gus', guest: true });
  const me = (await a.as('Gus')('/session')).body.actor;
  expect(me.terms).toBeUndefined();
  expect(me.guest.until).toBeGreaterThan(Date.now() + GUEST_MS - 60_000);
  expect((await a.as(null)(`/players/${me.id}`)).body.guest).toBe(true);
  expect((await act('Gus', t, 'guest', { name: 'Two', terms: TERMS_VERSION })).status).toBe(409);

  expect((await a.as('Gus')('/tables', { game: 'race', pace: 'live' })).status).toBe(403);
  expect((await act('Gus', t, 'invite', { player: a.ids.bob })).status).toBe(403);
  expect((await act('Gus', t, 'start')).status).toBe(403);
  expect((await a.as('Gus')('/matches', { game: 'race' })).status).toBe(403);
  expect((await a.as('Gus')('/auth/signout', {})).status).toBe(409);
  expect((await a.as('Gus')(`/tables/${t.id}/partners`)).body).toEqual([]);

  await act('ann', t, 'start');
  await finish(t);
  const h = (await casual('Gus')).body;
  expect(h.played).toBe(1);
  expect(h.matches[0]).toMatchObject({ game: 'race', with: ['Ann'], ranked: false });
  expect((await a.as('ann')(`/players/${me.id}/matches?casual=1`)).status).toBe(403);
  expect((await a.as(null)(`/players/${me.id}/matches`)).body.played).toBe(0);

  // People who played with a guest can invite them back.
  const next = await open('ann', 'duel');
  expect((await a.as('ann')(`/tables/${next.id}/partners`)).body[0].id).toBe(me.id);
  await act('ann', next, 'invite', { player: me.id });
  expect((await a.as('Gus')('/table-invites')).body).toHaveLength(1);
  expect((await act('Gus', next, 'join')).body.status).toBe('playing');
});

it('keeps ranked tables for accounts', async () => {
  const ranked = await open('bob', 'race', { casual: false });
  expect(ranked.guests).toBeUndefined();
  expect((await ask(ranked, 'Gus')).status).toBe(403);
  const t = await open();
  await guest(t);
  expect((await act('Gus', ranked, 'join')).status).toBe(403);
  expect((await act('ann', t, 'setup', { casual: false })).status).toBe(409);
  expect((await see('ann', t)).casual).toBe(true);
});

it('carries a guest into a new account', async () => {
  const t = await open('ann', 'duel');
  await guest(t);
  await finish(t);
  const old = a.cookies.Gus;
  expect(await upgrade('Gus', 'gus-new')).toBe('/table/x');
  const me = (await a.as('Gus')('/session')).body.actor;
  expect(me).toEqual({ id: a.ids.Gus, name: 'Gus', maker: false, moderator: false });
  expect((await a.call('/api/session', undefined, { cookie: old })).body.actor.id).toBeNull();
  expect((await casual('Gus')).body.played).toBe(1);
  const now = await see('Gus', t);
  expect(now.players[1]).toMatchObject({ id: a.ids.Gus, name: 'Gus' });
  expect(now.players[1].guest).toBeUndefined();
  expect((await act('ann', t, 'setup', { casual: false })).status).toBe(200);
});

it('asks for another name when an account holds the guest’s', async () => {
  const t = await open();
  await guest(t, 'Bob');
  expect(await upgrade('Bob', 'robert')).toMatch(/^\/welcome/);
  const acct = (await a.as('Bob')('/account')).body;
  expect(acct).toMatchObject({ id: a.ids.Bob, named: false });
  expect(acct.name).toMatch(/^Bob \d+$/);
});

it('moves seats and results into an existing account where they fit', async () => {
  const t = await open('ann', 'duel');
  await guest(t);
  await finish(t);
  await act('ann', t, 'rematch');
  await act('Gus', t, 'rematch');
  const shared = await open('bob');
  await act('Gus', shared, 'join');
  const id = a.ids.Gus;
  for (const k of ['ann', 'bob'])
    await a.as('Gus')('/reports', { target: { kind: 'player', player: a.ids[k] }, reason: 'spam' });
  await upgrade('Gus', 'bob');
  expect(await a.app.services.get(PLAYERS).get(id)).toBeNull();
  const now = await see('bob', t);
  expect(now.status).toBe('playing');
  expect(now.match!.observation.me).not.toBeNull();
  expect((await casual('bob')).body.played).toBe(1);
  expect(await a.app.store.all('SELECT reporter FROM mod_reports')).toEqual([
    { reporter: a.ids.bob },
  ]);
  expect((await see('bob', shared)).players.map((p) => p.id)).toEqual([a.ids.bob]);
});

it('deletes a guest at once, and when they expire', async () => {
  const t = await open();
  await guest(t);
  await guest(t, 'Hal');
  expect((await a.as('Gus')('/account/delete', {})).body.to).toBe('/signin?done=guest');
  expect(await a.app.services.get(PLAYERS).get(a.ids.Gus)).toBeNull();
  expect((await see('ann', t)).players.map((p) => p.name)).toEqual(['Ann', 'Hal']);

  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + GUEST_MS + 1000 });
  expect((await a.as('Hal')('/session')).body.actor.id).toBeNull();
  await guest(await open(), 'Ivy');
  expect(await a.app.services.get(PLAYERS).get(a.ids.Hal)).toBeNull();
  expect(await guests()).toBe(1);
});

it('limits how many guests join and how much they play', async () => {
  const t = await open();
  BUDGET.guests.total = 1;
  await guest(t);
  expect((await ask(t, 'Hal')).status).toBe(503);
  BUDGET.guests.total = limits.total;

  BUDGET.guests.tables = 1;
  const other = await open('bob');
  expect((await act('Gus', other, 'join')).status).toBe(409);

  BUDGET.guests.matchesPerHour = 1;
  await act('ann', t, 'start');
  await finish(t);
  await act('ann', t, 'rematch');
  expect((await act('Gus', t, 'rematch')).status).toBe(429);

  await a.close();
  BUDGET.guests.perClientHour = 2;
  a = await arena({ race }, ['ann'], [tables, moderation], undefined, true);
  const u = await open();
  await guest(u);
  await a.as('Gus')('/account/delete', {});
  await guest(u);
  await a.as('Gus')('/account/delete', {});
  expect((await ask(u, 'Gus')).status).toBe(429);
});

it('screens names', () => {
  for (const bad of ['f u c k', 'Sh1t', 'fuuuuck you', 'www.spam.com', '555 123 4567', 'Bot 2'])
    expect([bad, refuseName(bad)]).not.toEqual([bad, null]);
  for (const ok of ['Scunthorpe', 'Cassandra', 'Therapist', 'Sam 2004', 'Nigel', 'Dickens', 'Zoë'])
    expect([ok, refuseName(ok)]).toEqual([ok, null]);
});

it('lets hosts remove guests and closes the table to more', async () => {
  const t = await open();
  await guest(t);
  await act('bob', t, 'join');
  expect((await act('bob', t, 'remove', { player: a.ids.Gus })).status).toBe(403);
  expect((await act('ann', t, 'remove', { player: a.ids.bob })).status).toBe(400);
  const after = (await act('ann', t, 'remove', { player: a.ids.Gus })).body as Table;
  expect(after.players).toHaveLength(2);
  expect(after.guests).toBeUndefined();
  expect((await ask(t, 'Hal')).status).toBe(403);
  expect((await act('Gus', t, 'join')).status).toBe(403);
});

it('moderates guests and caps their reports', async () => {
  const t = await open();
  await guest(t);
  const report = (who: string, target: object) => a.as(who)('/reports', { target, reason: 'spam' });
  const about = (k: string) => ({ kind: 'player', player: a.ids[k] });
  expect((await report('ann', about('Gus'))).status).toBe(200);
  expect((await report('Gus', { kind: 'game', game: 'race' })).status).toBe(403);
  BUDGET.guests.reports = 1;
  expect((await report('Gus', about('ann'))).status).toBe(200);
  expect((await report('Gus', about('bob'))).status).toBe(429);
  await a.as('mod')('/moderation/act', { target: about('Gus'), hidden: true });
  const now = await see('ann', t);
  expect(now.players).toHaveLength(1);
  expect(now.guests).toBeUndefined();
  // A hidden guest stays hidden in a new account.
  await upgrade('Gus', 'gus-new');
  expect((await a.as('Gus')('/session')).body.actor.hidden).toBe(true);
});

it('passes hosting to accounts and closes a table only guests remain at', async () => {
  const t = await open();
  await guest(t);
  await act('bob', t, 'join');
  await finish(t);
  await act('ann', t, 'leave');
  expect((await see('bob', t)).host).toBe(a.ids.bob);
  await act('bob', t, 'leave');
  expect((await a.as('Gus')(`/tables/${t.id}`)).status).toBe(404);
  expect((await a.app.services.get(MATCHES).count(a.ids.Gus, 0)).all).toBe(1);
});

it('never has a guest’s device run a match', async () => {
  PEER_TIMING.graceMs = 20;
  const t = await open('ann', 'duel');
  await guest(t);
  const watch = (who: string) => {
    const ws = new WebSocket(
      `${a.url.replace('http', 'ws')}/api/live?table=${t.id}&peer=device-${who}-123456`,
      { headers: { cookie: a.cookies[who] } } as any,
    );
    const seen: Table[] = [];
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (!m.peer) seen.push(m);
    };
    return { ws, seen };
  };
  const g = watch('Gus');
  await vi.waitFor(() => expect(g.seen.length).toBeGreaterThan(0));
  expect(g.seen.at(-1)!.peers!.host).toBeNull();
  const h = watch('ann');
  await vi.waitFor(() => expect(g.seen.at(-1)!.peers!.host).toBe(a.ids.ann));
  h.ws.close();
  await vi.waitFor(() => expect(g.seen.at(-1)!.peers!.host).toBeNull());
  await new Promise((r) => setTimeout(r, 80));
  expect(g.seen.some((s) => s.peers?.host === a.ids.Gus)).toBe(false);
  g.ws.close();
});

const DAY = 86_400_000;
const start = (o: object = {}) =>
  fetch(`${a.url}/api/tables/guest`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Gus', terms: TERMS_VERSION, game: 'duel', ...o }),
  });
async function host(name = 'Gus', game = 'duel'): Promise<Table> {
  const res = await start({ name, game });
  const body = await res.json();
  expect(res.status, JSON.stringify(body)).toBe(200);
  a.cookies[name] = cookieFrom(res, 'session')!;
  a.ids[name] = body.host;
  return body;
}
const until = async (k: string) => (await a.app.services.get(PLAYERS).get(a.ids[k]))!.guest!.until;

it('lets a new guest host a casual unhurried table', async () => {
  expect((await start({ game: 'nope' })).status).toBe(404);
  expect((await start({ casual: false })).status).toBe(403);
  expect((await start({ pace: 'live' })).status).toBe(403);
  expect((await start({ direct: true })).status).toBe(403);
  expect((await start({ terms: 0 })).status).toBe(409);
  expect(await guests()).toBe(0);

  const t = await host('Gus', 'race');
  expect(t).toMatchObject({ pace: 'unhurried', casual: true, direct: false, guests: true });
  expect((await a.as('Gus')('/tables', { game: 'race', casual: false })).status).toBe(403);
  expect((await act('Gus', t, 'setup', { pace: 'live' })).status).toBe(403);
  expect((await act('Gus', t, 'setup', { casual: false })).status).toBe(403);
  expect((await act('Gus', t, 'setup', { direct: true })).status).toBe(403);
  expect((await act('Gus', t, 'settings', { settings: {} })).status).toBe(200);
  expect((await act('Gus', t, 'remove', { player: a.ids.Gus })).status).toBe(400);
  expect((await open('Gus', 'duel')).pace).toBe('unhurried');

  await guest(t, 'Hal');
  expect((await act('Hal', t, 'start')).status).toBe(403);
  const on = (await act('Gus', t, 'start')).body as Table;
  expect(on).toMatchObject({ status: 'playing', direct: false, ranked: false });
  await a.as('Gus')(`/matches/${on.match!.id}/moves`, { move: ['go'], seq: 0 });
  await act('Gus', t, 'leave');
  expect((await see('Hal', t)).host).toBe(a.ids.Hal);
});

it('keeps a guest who plays for longer, up to a limit', async () => {
  const t = await host();
  const on = await guest(t, 'Hal');
  const born = Date.now();
  await a.as('Gus')(`/matches/${on.match!.id}/moves`, { move: ['go'], seq: 0 });
  expect(await until('Gus')).toBeGreaterThanOrEqual(born + 30 * DAY);
  expect(await until('Hal')).toBeLessThan(born + 8 * DAY);

  await rewrite(a, 'UPDATE players SET created = ? WHERE id = ?', born - 80 * DAY, a.ids.Hal);
  await a.app.services.get(GUEST_PLAYERS).played(a.ids.Hal);
  expect(await until('Hal')).toBe(born + 10 * DAY);

  vi.useFakeTimers({ toFake: ['Date'], now: born + 20 * DAY });
  const res = await fetch(`${a.url}/api/session`, { headers: { cookie: a.cookies.Gus } });
  expect((await res.json()).actor.id).toBe(a.ids.Gus);
  expect(res.headers.get('set-cookie')).toMatch(/Max-Age=60\d{5}/);
  expect((await a.as('Hal')('/session')).body.actor.id).toBeNull();
});

it('carries hosting into an existing account and hands it to accounts first', async () => {
  const t = await host('Gus', 'race');
  await guest(t, 'Hal');
  await act('ann', t, 'join');
  await act('Gus', t, 'forfeit', { match: (await see('Gus', t)).match!.id });
  await upgrade('Gus', 'bob');
  expect((await see('bob', t)).host).toBe(a.ids.bob);
  await act('bob', t, 'leave');
  expect((await see('Hal', t)).host).toBe(a.ids.ann);
});

it('limits the tables guests host and the games only guests play', async () => {
  BUDGET.guests.hostsBelow = 1;
  const t = await host();
  expect((await start({ name: 'Hal' })).status).toBe(503);
  BUDGET.guests.hosted = 1;
  expect((await a.as('Gus')('/tables', { game: 'race' })).status).toBe(503);
  await guest(t, 'Hal');
  expect(await guests()).toBe(2);

  await a.close();
  Object.assign(BUDGET.guests, limits, { onlyMatchesPerHour: 1, opensPerHour: 1 });
  a = await arena({ race, duel }, ['ann'], [tables, moderation]);
  const u = await host();
  expect((await a.as('Gus')('/tables', { game: 'race' })).status).toBe(429);
  const on = await guest(u, 'Hal');
  await act('Gus', u, 'forfeit', { match: on.match!.id });
  await act('Gus', u, 'rematch');
  expect((await act('Hal', u, 'rematch')).status).toBe(429);
  const v = await open('ann', 'duel');
  expect((await act('Hal', v, 'join')).body.status).toBe('playing');
});

it('keeps one open report per target when a guest signs in to an existing account', async () => {
  BUDGET.guests.reports = 10;
  const t = await open();
  await guest(t);
  const report = (who: string, about: string, note: string) =>
    a.as(who)('/reports', {
      target: { kind: 'player', player: a.ids[about] },
      reason: 'spam',
      note,
    });
  // A closed report of the guest moves beside the account's open one.
  await report('Gus', 'ann', 'closed');
  const [c] = (await a.as('mod')('/moderation')).body.cases;
  await a.as('mod')(`/moderation/${c.subject.key}`, { action: 'dismiss' });
  await report('bob', 'ann', 'held');
  await report('Gus', 'ann', 'twice');
  await report('Gus', 'maker', 'moved');
  await report('bob', 'maker', 'earlier');
  const cases = (await a.as('mod')('/moderation')).body.cases;
  const both = cases.find((x: any) => x.subject.player.id === a.ids.maker);
  await a.as('mod')(`/moderation/${both.subject.key}`, { action: 'dismiss' });
  await report('Gus', 'maker', 'fresh');
  await upgrade('Gus', 'bob');
  const left = await a.app.store.all<{ reporter: string; note: string }>(
    'SELECT reporter, note FROM mod_reports ORDER BY id',
  );
  expect(left.map((r) => r.note)).toEqual(['closed', 'held', 'moved', 'earlier', 'fresh']);
  expect(new Set(left.map((r) => r.reporter))).toEqual(new Set([a.ids.bob]));
});
