import { afterEach, beforeEach, expect, it } from 'vitest';
import { TERMS_VERSION } from 'zolvery/platform';
import { cookieFrom } from '../auth/testing';
import { PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { insertRows } from '../core/store';
import { arena } from '../matches/testing';
import tables from '../tables';
import { count, probed, rally } from '../tables/testing';
import moderation, { MOD_LIMITS } from '.';

let s: Awaited<ReturnType<typeof arena>>;
let probe: ReturnType<typeof probed>;
const saved = { mod: { ...MOD_LIMITS }, db: { ...BUDGET.db }, guests: { ...BUDGET.guests } };
beforeEach(async () => {
  probe = probed(moderation);
  s = await arena({ rally }, ['ann', 'bob', 'cat', 'dan'], [probe.feature, tables]);
});
afterEach(async () => {
  Object.assign(MOD_LIMITS, saved.mod);
  Object.assign(BUDGET.db, saved.db);
  Object.assign(BUDGET.guests, saved.guests);
  await s.close();
});

const store = () => s.app.store;
const about = (who: string) => ({ kind: 'player', player: s.ids[who] });
const report = (who: string, target: string) =>
  s.as(who)('/reports', { target: about(target), reason: 'spam' });
const statuses = (rs: { status: number }[]) => rs.map((r) => r.status).sort();
const many = (n: number) => Array.from({ length: n }, (_, i) => i);

const targets = (n: number, player: string | null = null) =>
  insertRows(
    store(),
    'mod_targets',
    many(n).map((i) => ({ key: `k${i}`, kind: 'game', game: 'rally', player, title: '' })),
  );
const reports = (n: number, reporter: string, closed: number | null, target = 'k0') =>
  insertRows(
    store(),
    'mod_reports',
    many(n).map(() => ({ target, reporter, reason: 'spam', note: '', at: 1, closed })),
  );
/** `n` more players, each with an open report about `target`. */
async function crowd(n: number, target: string) {
  await insertRows(
    store(),
    'players',
    many(n).map((i) => ({
      id: `p${i}`,
      subject: `p${i}`,
      email: '',
      name: `p${i}`,
      name_key: `p${i}`,
      created: 1,
    })),
  );
  await insertRows(
    store(),
    'mod_reports',
    many(n).map((i) => ({ target, reporter: `p${i}`, reason: 'spam', note: '', at: 1 })),
  );
  return many(n).map((i) => `p${i}`);
}
const open = async () =>
  (await store().all('SELECT id FROM mod_reports WHERE closed IS NULL')).length;

it('holds the daily limit on reports sent together', async () => {
  MOD_LIMITS.reportsPerDay = 2;
  const rs = await Promise.all(['bob', 'cat', 'dan', 'maker'].map((w) => report('ann', w)));
  expect(statuses(rs)).toEqual([200, 200, 429, 429]);
  expect(await count(store(), 'mod_reports')).toBe(2);
});

it('counts each guest report once against the shared limit', async () => {
  await s.close();
  BUDGET.guests.reports = 3;
  BUDGET.guests.reportsPerDay = 2;
  s = await arena({ rally }, ['ann', 'bob', 'cat'], [moderation, tables]);
  const res = await fetch(`${s.url}/api/tables/guest`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ game: 'rally', name: 'Gus', terms: TERMS_VERSION }),
  });
  s.cookies.gus = cookieFrom(res, 'session')!;
  const rs = await Promise.all(['ann', 'bob', 'cat'].map((w) => report('gus', w)));
  expect(statuses(rs)).toEqual([200, 200, 429]);
});

it('holds the limit on blocks made together', async () => {
  MOD_LIMITS.blocks = 2;
  const rs = await Promise.all(
    ['bob', 'cat', 'dan', 'maker'].map((w) =>
      s.as('ann')(`/blocks/${s.ids[w]}`, { blocked: true }),
    ),
  );
  expect(statuses(rs)).toEqual([200, 200, 409, 409]);
  expect(await count(store(), 'mod_blocks')).toBe(2);
});

it('sweeps old reports and empty targets in batches', async () => {
  BUDGET.db.batchRows = 3;
  MOD_LIMITS.targetBatch = 3;
  await targets(8);
  await reports(8, s.ids.ann, 2);
  await reports(1, s.ids.ann, Date.now(), 'k7');
  await probe.sweep();
  expect(await count(store(), 'mod_reports')).toBe(1);
  expect(await store().all('SELECT key FROM mod_targets')).toEqual([{ key: 'k7' }]);
});

it('closes a crowd of reports in batches', async () => {
  BUDGET.db.batchRows = 3;
  await report('ann', 'bob');
  const key = async () => (await s.as('mod')('/moderation')).body.cases[0].subject.key;
  const k = await key();
  await crowd(8, k);
  expect((await s.as('mod')(`/moderation/${k}`, { action: 'dismiss' })).status).toBe(200);
  expect(await open()).toBe(0);

  await store().run('UPDATE mod_reports SET closed = NULL');
  expect((await s.as('mod')(`/moderation/${k}`, { action: 'hide' })).status).toBe(200);
  expect(await open()).toBe(0);
});

it('keeps a hiding made while the queue was being read', async () => {
  await s.as('mod')('/moderation/act', { target: about('bob'), hidden: true });
  await store().run('UPDATE mod_targets SET hidden_at = 5');
  const players = s.app.services.get(PLAYERS);
  await players.setHidden(s.ids.bob, false);
  const run = store().run;
  store().run = async (sql, ...p) => {
    if (sql.includes('hidden_at = NULL')) {
      store().run = run;
      await run('UPDATE mod_targets SET hidden_at = 9');
    }
    return run(sql, ...p);
  };
  await s.as('mod')('/moderation');
  expect(await store().get('SELECT hidden_at FROM mod_targets')).toEqual({ hidden_at: 9 });
});

it('clears the reports and blocks of a deleted player in stages', async () => {
  BUDGET.db.batchRows = 3;
  await targets(1, s.ids.bob);
  await reports(7, s.ids.bob, 2);
  const others = await crowd(7, 'k0');
  await insertRows(
    store(),
    'mod_blocks',
    others.flatMap((p) => [
      { viewer: s.ids.bob, player: p, at: 1 },
      { viewer: p, player: s.ids.bob, at: 1 },
    ]),
  );
  await report('ann', 'cat');
  await probe.drain(s.ids.bob);
  await probe.drain(s.ids.bob);
  expect(await count(store(), 'mod_blocks')).toBe(0);
  expect(await count(store(), 'mod_reports')).toBe(1);
});
