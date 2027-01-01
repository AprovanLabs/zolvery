import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GUEST, TERMS_VERSION } from 'zolvery/platform';
import { defineFeature, PLAYERS, type Players } from '../core/app';
import { BUDGET } from '../core/config';
import { testStore } from '../core/db/teststore';
import { HttpError } from '../core/http';
import { mirrorJournal, openJournal } from '../core/journal';
import { lookups } from '../core/shared';
import { inBatches, insertRows, type Store, StoreError } from '../core/store';
import { testServer } from '../core/testing';
import { createPlayers, MIGRATIONS } from './players';
import { auth, cookieFrom, signIn, visit } from './testing';

const limits = { auth: { ...BUDGET.auth }, guests: { ...BUDGET.guests }, db: { ...BUDGET.db } };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
  Object.assign(BUDGET.auth, limits.auth);
  Object.assign(BUDGET.guests, limits.guests);
  Object.assign(BUDGET.db, limits.db);
  for (const c of closers.splice(0).reverse()) await c();
  vi.restoreAllMocks();
});

async function folder() {
  const dir = await mkdtemp(join(tmpdir(), 'zolvery-auth-'));
  closers.push(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

async function serve(...args: Parameters<typeof testServer>) {
  const s = await testServer(...args);
  closers.push(() => s.close());
  return s;
}

/** Players over a store whose transactions may overlap. */
async function direct(moderator?: string) {
  const sent: string[] = [];
  const db = await testStore(':memory:', { queue: false, onQuery: (q) => void sent.push(q) });
  closers.push(() => db.close());
  await db.migrate('auth', MIGRATIONS);
  const journal = openJournal(await folder());
  return { db, sent, journal, players: createPlayers(db, journal, moderator) };
}

const who = (name: string, email = `${name}@example.test`) => ({
  subject: `fake:${name}`,
  email,
  name,
});
const count = async (db: Store, table: string) =>
  (await db.get<{ n: number }>(`SELECT count(*) AS n FROM ${table}`))!.n;
const many = <T>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i));
const won = async (all: Promise<unknown>[]) =>
  (await Promise.allSettled(all)).filter((r) => r.status === 'fulfilled').length;

it('identifies a returning player without a query and forgets changes at once', async () => {
  const sent: string[] = [];
  const s = await serve([auth], { db: { onQuery: (q) => void sent.push(q) } });
  const mod = await signIn(s, 'mod', { moderator: true });
  const a = await signIn(s, 'ada');
  const me = async () => (await s.call('/api/session', undefined, a.headers)).body.actor;
  const people = s.app.services.get(PLAYERS);
  await me();
  sent.length = 0;
  expect((await me()).name).toBe('ada');
  expect((await people.get(a.id))?.name).toBe('ada');
  expect((await s.call('/api/account', undefined, a.headers)).status).toBe(200);
  expect(sent).toEqual([]);

  await s.call('/api/account/name', { name: 'Grace' }, a.headers);
  expect((await me()).name).toBe('Grace');
  const { token } = (await s.call('/api/invites', {}, mod.headers)).body;
  await s.call('/api/invites/accept', { token }, a.headers);
  expect((await me()).maker).toBe(true);
  await s.call(`/api/makers/${a.id}/remove`, {}, mod.headers);
  expect((await me()).maker).toBe(false);

  // Hidden inside another feature's transaction, which sees its own change.
  await s.app.store.tx(async () => {
    await people.setHidden(a.id, true);
    expect((await people.get(a.id))?.hidden).toBe(true);
  });
  expect((await me()).hidden).toBe(true);
  await expect(
    s.app.store.tx(async () => {
      await people.setHidden(a.id, false);
      throw new Error('no');
    }),
  ).rejects.toThrow('no');
  expect((await me()).hidden).toBe(true);
  await people.setHidden(a.id, false);
  expect((await me()).hidden).toBeUndefined();

  await s.call('/api/auth/signout', {}, a.headers);
  expect(await me()).toEqual(GUEST);
});

it('never keeps a value read while it changed', async () => {
  const { db } = await direct();
  const kept = lookups<string>(db, 10);
  let answer!: (v: string) => void;
  const slow = kept.get('k', () => new Promise((r) => (answer = r)));
  await db.tx(() => kept.drop('k'));
  answer('old');
  expect(await slow).toBe('old');
  expect(await kept.get('k', async () => 'new')).toBe('new');
  expect(await kept.get('k', async () => 'other')).toBe('new');

  // After a commit that never reported back, reads go to the store.
  await db
    .tx(() => {
      kept.drop('k');
      throw new StoreError('unknown', 'lost');
    })
    .catch(() => {});
  expect(await kept.get('k', async () => 'one')).toBe('one');
  expect(await kept.get('k', async () => 'two')).toBe('two');
});

/** A feature whose rows are too many to delete at once. */
function bulk(state: { broken: boolean; drained: number }) {
  return defineFeature({
    name: 'bulk',
    after: ['auth'],
    migrations: ['CREATE TABLE bulk (id INTEGER PRIMARY KEY, player TEXT NOT NULL)'],
    setup({ store, services }) {
      const people: Players = services.get(PLAYERS);
      people.onDelete(
        async (id) => {
          if (await store.get('SELECT id FROM bulk WHERE player = ? LIMIT 1', id))
            throw new StoreError('limit', 'Too many rows');
        },
        {
          drain: async (id) => {
            await inBatches(
              store,
              async (limit) => {
                if (state.broken && state.drained) throw new Error('Cut short');
                const { changes } = await store.run(
                  'DELETE FROM bulk WHERE id IN (SELECT id FROM bulk WHERE player = ? LIMIT ?)',
                  id,
                  limit,
                );
                store.afterCommit(() => {
                  state.drained += changes;
                });
                return changes;
              },
              { size: 5 },
            );
          },
        },
      );
    },
  });
}

it('finishes an interrupted staged deletion on restart', async () => {
  const dataDir = await folder();
  let copy: Buffer | null = null;
  closers.push(
    await mirrorJournal(dataDir, {
      read: async () => copy,
      write: async (d) => {
        copy = d;
      },
    }),
  );
  const state = { broken: true, drained: 0 };
  let s = await testServer([auth, bulk(state)], { dataDir });
  const a = await signIn(s, 'ada');
  await insertRows(
    s.app.store,
    'bulk',
    many(12, () => ({ player: a.id })),
  );
  const res = await fetch(`${s.url}/api/account/delete`, {
    method: 'POST',
    headers: { ...a.headers, 'content-type': 'application/json' },
    body: '{}',
  });
  const { to } = await res.json();
  const done = await visit(s, to, `${cookieFrom(res, 'flow')}; ${a.cookie}`);
  expect(done.headers.get('location')).toBe('/account?error=undeleted');
  expect(state.drained).toBe(5);
  expect(String(copy)).toContain(a.id);
  expect((await s.call('/api/account', undefined, a.headers)).status).toBe(401);

  // While it can't finish, signing in opens no session.
  const start = await visit(s, '/api/auth/signin');
  const flow = new URL(start.headers.get('location')!, s.url).searchParams.get('state');
  const again = await visit(
    s,
    `/api/auth/callback?state=${flow}&code=ada`,
    cookieFrom(start, 'flow'),
  );
  expect(again.headers.get('location')).toBe('/signin?error=failed');
  expect(await count(s.app.store, 'sessions')).toBe(0);
  await s.close();

  state.broken = false;
  s = await serve([auth, bulk(state)], { dataDir });
  expect(state.drained).toBe(12);
  expect(await count(s.app.store, 'players')).toBe(0);
  expect((await signIn(s, 'ada')).id).not.toBe(a.id);
});

it('finishes an interrupted deletion later and keeps refusals', async () => {
  const { db, journal, players } = await direct();
  let refuse = true;
  let broken = true;
  const heavy = new Set<string>();
  players.service.onDelete(
    async (id) => {
      if (refuse) throw new HttpError(409, 'Busy');
      if (heavy.has(id)) throw new StoreError('limit', 'Too many rows');
    },
    {
      drain: async (id) => {
        if (broken) throw new Error('Cut short');
        heavy.delete(id);
      },
    },
  );
  const a = await players.signIn(who('ada'));
  const b = await players.signIn(who('bob'));
  heavy.add(a.player.id).add(b.player.id);
  await expect(players.remove(a.player.id)).rejects.toThrow('Busy');
  expect(journal.keys('account')).toEqual([]);
  expect(await players.session(a.token)).toBeTruthy();

  refuse = false;
  await expect(players.remove(a.player.id, true)).rejects.toThrow('Cut short');
  await expect(players.remove(b.player.id)).rejects.toThrow('Cut short');
  expect(await players.session(a.token)).toBeUndefined();
  await players.tidy();
  expect(await count(db, 'players')).toBe(2);

  broken = false;
  await players.finish('fake:ada');
  expect(await players.owes('fake:ada')).toBe(true);
  await players.settled('fake:ada');
  expect(await players.owes('fake:ada')).toBe(false);
  await players.tidy();
  expect(await count(db, 'players')).toBe(0);
});

it('clears expired sessions in batches', async () => {
  const { db, sent, players } = await direct();
  BUDGET.db.batchRows = 4;
  const { player } = await players.signIn(who('ada'));
  await insertRows(
    db,
    'sessions',
    many(10, (i) => ({ hash: `s${i}`, player: player.id, expires: 1 })),
  );
  sent.length = 0;
  await players.tidy();
  expect(await count(db, 'sessions')).toBe(1);
  expect(sent.filter((q) => q.startsWith('DELETE FROM sessions')).length).toBeGreaterThan(2);
});

it('drops the retired API tokens and keeps players and sessions', async () => {
  const file = join(await folder(), 'z.db');
  const old = await testStore(file);
  const drop = MIGRATIONS.findIndex((m) => m.includes('DROP TABLE api_tokens'));
  await old.migrate('auth', MIGRATIONS.slice(0, drop));
  await old.run(
    "INSERT INTO players (id, subject, email, name, name_key, maker, created) VALUES ('p', 'p', '', 'p', 'p', 1, 0)",
  );
  await old.run("INSERT INTO sessions (hash, player, expires) VALUES ('s', 'p', 1)");
  await old.run(
    "INSERT INTO api_tokens (id, hash, player, name, scope, created, expires) VALUES ('t', 'h', 'p', 'n', 'drafts', 0, 1)",
  );
  await old.close();
  const db = await testStore(file);
  closers.push(() => db.close());
  await db.migrate('auth', MIGRATIONS);
  await expect(count(db, 'api_tokens')).rejects.toThrow();
  expect(await count(db, 'players')).toBe(1);
  expect(await count(db, 'sessions')).toBe(1);
  await db.run("DELETE FROM players WHERE id = 'p'");
  expect(await count(db, 'sessions')).toBe(0);
});

it('looks up more players than one statement holds', async () => {
  const { players } = await direct();
  const ids = [];
  for (const n of ['ada', 'bob', 'cyd']) ids.push((await players.signIn(who(n))).player.id);
  BUDGET.db.params = 2;
  expect((await players.service.names([...ids, ids[0]])).size).toBe(3);
  expect((await players.service.joined(ids)).size).toBe(3);
});

it('makes one first moderator when two candidates sign in together', async () => {
  const { db, players } = await direct('boss@example.test');
  await Promise.all(many(3, (i) => players.signIn(who(`boss${i}`, 'boss@example.test'))));
  expect(await db.all('SELECT id FROM players WHERE moderator = 1')).toHaveLength(1);
});

it('gives people who sign up together under one name different names', async () => {
  const { players } = await direct();
  const made = await Promise.all(many(3, (i) => players.signIn({ ...who(`p${i}`), name: 'Sam' })));
  expect(new Set(made.map((m) => m.player.name)).size).toBe(3);
  expect(await won(made.map((m) => players.rename(m.player.id, 'Robin')))).toBe(1);
  const twice = await Promise.all([players.signIn(who('dup')), players.signIn(who('dup'))]);
  expect(twice[0].player.id).toBe(twice[1].player.id);
});

it('holds its limits under concurrent calls', async () => {
  const { db, players } = await direct();
  BUDGET.guests.total = 2;
  BUDGET.auth.openInvites = 2;
  const admits = many(4, () => vi.fn());
  expect(
    await won(admits.map((admit, i) => players.addGuest(`Gus${i}`, TERMS_VERSION, admit))),
  ).toBe(2);
  // A retried transaction doesn't count twice.
  for (const admit of admits) expect(admit.mock.calls.length).toBeLessThanOrEqual(1);
  expect(await count(db, 'players')).toBe(2);

  const { player } = await players.signIn(who('ada'));
  expect(await won(many(4, () => players.createInvite(player.id, '')))).toBe(2);
});

it('extends a guest and forgets the guest who signs up', async () => {
  const { players } = await direct();
  const g = await players.addGuest('Gus', TERMS_VERSION);
  const before = (await players.session(g.token))!.guest!;
  await players.keepGuest(g.player.id);
  expect((await players.session(g.token))!.guest).toBeGreaterThan(before);
  const a = await players.signIn(who('gus'), g.player.id);
  expect(a.player.id).toBe(g.player.id);
  expect(await players.session(g.token)).toBeUndefined();
  expect((await players.service.get(a.player.id))?.guest).toBeUndefined();
});

it('lifts again suspensions that an older backup brought back', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { db, journal, players } = await direct();
  const [ada, bob, cyd] = await Promise.all(
    ['ada', 'bob', 'cyd'].map(async (n) => (await players.signIn(who(n))).player.id),
  );
  for (const id of [ada, bob, cyd]) await players.service.setSuspended(id, true);
  const { at } = (await players.service.suspended(3)).find((s) => s.id === ada)!;
  await players.service.setSuspended(ada, false);
  await players.service.setSuspended(bob, false);
  // Suspended again later, which the earlier lift doesn't cover.
  await players.service.setSuspended(bob, true);
  await db.run('INSERT INTO suspensions (player, at) VALUES (?, ?)', ada, at);
  await db.run('UPDATE players SET hidden = 2 WHERE id = ?', ada);
  // A moderator suspended before moderators were exempt.
  await db.run('UPDATE players SET moderator = 1 WHERE id = ?', cyd);

  const after = createPlayers(db, journal);
  expect(await after.service.removeSuspended(Date.now() + 1000, 10, 0)).toBe(0);
  expect(await after.service.heldSuspensions(Date.now() + 1000)).toMatchObject({ count: 2 });
  await after.replay();
  expect((await after.service.suspended(10)).map((s) => s.id)).toEqual([bob]);
  expect((await after.service.get(ada))?.hidden).toBeUndefined();
  expect((await after.service.get(cyd))?.moderator).toBe(true);
});

it('removes only identities left by deletions made without an owner', async () => {
  const { players } = await direct();
  const real = (n: string) => ({ ...who(n), subject: `pool:${n}` });
  const ada = (await players.signIn(real('ada'))).player.id;
  const bob = (await players.signIn(real('bob'))).player.id;
  const cyd = (await players.signIn(real('cyd'))).player.id;
  await players.remove(ada, true);
  for (const id of [bob, cyd]) await players.service.setSuspended(id, true);
  expect(await players.service.removeSuspended(Date.now(), 10, 10)).toBe(2);
  await players.awaitOwner('pool:cyd');
  const gone: string[] = [];
  expect(await players.settleOwed(async (s) => void gone.push(s), 10)).toBe(1);
  expect(gone).toEqual(['pool:bob']);
  expect(await players.owes('pool:ada')).toBe(true);
  expect(await players.owes('pool:cyd')).toBe(true);
});
