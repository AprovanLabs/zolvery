import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS } from '../auth/players';
import { BUDGET } from '../core/config';
import type { StoreOptions } from '../core/db/store';
import { testStore } from '../core/db/teststore';
import { createLedger, type LedgerPlan, ledgerSql } from '../core/ledger';
import { insertRows, type Store, StoreError } from '../core/store';
import { assistPlan, HARD_CAP, LEDGER_SQL } from './budget';
import { CREDIT, CREDITS_SQL, createCredits } from './credits';
import { MICROS } from './provider';

const opened: Store[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const s of opened.splice(0)) await s.close();
});

describe('ledger', () => {
  const open = async (file = ':memory:') => {
    const s = await testStore(file);
    opened.push(s);
    await s.migrate('auth', MIGRATIONS);
    await s.migrate('assist', [LEDGER_SQL]);
    for (const id of ['x', 'y', 'z'])
      await s.run(
        `INSERT INTO players (id, subject, email, name, name_key, created)
         VALUES (?, ?, '', ?, ?, 0) ON CONFLICT DO NOTHING`,
        id,
        id,
        id,
        id,
      );
    return s;
  };

  it('refuses anything past the cap and renews the next day', async () => {
    let now = Date.parse('2026-12-30T03:00:00Z');
    const l = await createLedger(await open(), () => now, assistPlan());
    expect(HARD_CAP).toBe(2 * MICROS);
    const a = (await l.reserve('x', 1.5 * MICROS))!;
    expect(await l.reserve('y', 0.6 * MICROS)).toBeNull();
    await l.settle(a, 0.5 * MICROS);
    await l.settle(a, 0);
    expect(await l.spend()).toMatchObject({ spent: 0.5 * MICROS, reserved: 0 });
    const b = (await l.reserve('y', 1.5 * MICROS))!;
    await l.settle(b, null);
    expect(await l.short('z', 1)).toBe('all');
    expect(await l.reserve('z', 1)).toBeNull();
    now += 86_400_000;
    expect(await l.short('z', HARD_CAP)).toBeNull();
    await expect(l.setCap(HARD_CAP + 1)).rejects.toThrow();
    await l.setCap(MICROS);
    await l.setCap(0);
    expect(await l.reserve('x', 0)).toBeNull();
  });

  it("holds each maker to half of the day's cap", async () => {
    let now = Date.parse('2026-12-30T03:00:00Z');
    const l = await createLedger(await open(), () => now, assistPlan());
    await l.settle((await l.reserve('x', 0.6 * MICROS))!, null);
    const held = (await l.reserve('x', 0.4 * MICROS))!;
    expect(await l.short('x', 1)).toBe('share');
    expect(await l.reserve('x', 1)).toBeNull();
    expect(await l.reserve('y', 0.5 * MICROS)).not.toBeNull();
    await l.settle(held, 0.1 * MICROS);
    expect(await l.short('x', 0.3 * MICROS)).toBeNull();
    await l.setCap(MICROS * 1.5);
    expect(await l.short('x', 0.1 * MICROS)).toBe('share');
    now += 86_400_000;
    expect(await l.reserve('x', 0.5 * MICROS)).not.toBeNull();
    // One call is allowed even when it alone passes the share.
    expect(await l.reserve('z', 0.9 * MICROS)).not.toBeNull();
  });

  it('lets chosen accounts spend the whole cap', async () => {
    const l = await createLedger(
      await open(),
      Date.now,
      assistPlan(5 * MICROS, async (id) => id === 'x'),
    );
    await l.settle((await l.reserve('x', MICROS))!, null);
    await l.settle((await l.reserve('y', MICROS))!, null);
    expect(await l.short('x', 3 * MICROS)).toBeNull();
    expect(await l.short('y', 2 * MICROS)).toBe('share');
  });

  it('survives a restart and charges interrupted calls in full', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ledger-'));
    const file = join(dir, 'db');
    const one = await open(file);
    const l = await createLedger(one, Date.now, assistPlan());
    await l.setCap(MICROS);
    await l.reserve('x', 0.8 * MICROS);
    await one.close();
    const two = await open(file);
    const again = await createLedger(two, Date.now, assistPlan());
    expect(await again.spend()).toEqual({
      cap: MICROS,
      spent: 0.8 * MICROS,
      reserved: 0,
      calls: 1,
    });
    expect(await again.reserve('y', 0.3 * MICROS)).toBeNull();
    expect(await again.short('x', 1)).toBe('share');
    await two.close();
    rmSync(dir, { recursive: true });
  });
});

const DAY = 86_400_000;
const plan = (more: Partial<LedgerPlan> = {}): LedgerPlan => ({
  name: 'test',
  cap: 100,
  owner: 'account',
  ownerValue: '?',
  allows: async () => true,
  ...more,
});

async function store(o: StoreOptions = {}) {
  const s = await testStore(':memory:', o);
  opened.push(s);
  await s.migrate('auth', MIGRATIONS);
  await s.migrate('assist', [ledgerSql('test') + CREDITS_SQL]);
  for (const id of ['x', 'y'])
    await s.run(
      `INSERT INTO players (id, subject, email, name, name_key, created) VALUES (?, ?, '', ?, ?, 0)`,
      id,
      id,
      id,
      id,
    );
  return s;
}
/** Lets transactions overlap on Postgres, so only guards keep them apart. */
const overlapping = () => store({ queue: false, conflicts: false });
const times = <T>(n: number, fn: (i: number) => Promise<T>) =>
  Promise.all(Array.from({ length: n }, (_, i) => fn(i)));
const count = async (s: Store, from: string) =>
  (await s.get<{ n: number }>(`SELECT count(*) AS n FROM ${from}`))!.n;

/** Fails statements that match while `failing.on`. */
function breaker(match: RegExp, error: () => Error = () => new Error('Down')) {
  const failing = { on: false, left: Infinity };
  const onQuery = (sql: string) => {
    if (failing.on && failing.left > 0 && match.test(sql)) {
      failing.left--;
      throw error();
    }
  };
  return { failing, onQuery };
}

describe('ledger storage', () => {
  it('never passes the cap under concurrent reservations', async () => {
    const l = await createLedger(await overlapping(), Date.now, plan());
    const got = await times(6, (i) => l.reserve(`o${i}`, 30));
    expect(got.filter((id) => id !== null)).toHaveLength(3);
    expect(await l.spend()).toMatchObject({ reserved: 90, calls: 3 });
  });

  it("never passes an owner's share under concurrent reservations", async () => {
    const l = await createLedger(
      await overlapping(),
      Date.now,
      plan({
        allows: async (_, used, more) => {
          // Leaves room for another reservation to read the same total.
          await new Promise((ok) => setTimeout(ok, 5));
          return used + more <= 50;
        },
      }),
    );
    const got = await times(5, () => l.reserve('o', 20));
    expect(got.filter((id) => id !== null)).toHaveLength(2);
  });

  it('keeps reported totals right under concurrent settlements', async () => {
    const db = await overlapping();
    await db.migrate('totals', ['CREATE TABLE totals (id TEXT PRIMARY KEY, n INTEGER NOT NULL)']);
    await db.run("INSERT INTO totals (id, n) VALUES ('o', 0)");
    const l = await createLedger(
      db,
      Date.now,
      plan({
        changed: async (owner, used) => {
          await db.run('UPDATE totals SET n = ? WHERE id = ?', used, owner);
        },
      }),
    );
    const ids = await times(4, () => l.reserve('o', 20));
    await Promise.all(ids.map((id) => l.settle(id!, 5)));
    expect(await db.get('SELECT n FROM totals')).toEqual({ n: 20 });
  });

  it('prunes old rows in batches, outside the reserving transaction', async () => {
    const seen: string[] = [];
    const db = await store({ onQuery: (sql) => seen.push(sql) });
    const now = Date.parse('2026-12-30T03:00:00Z');
    const n = BUDGET.db.batchRows * 2 + 10;
    await insertRows(
      db,
      'test_spend',
      Array.from({ length: n }, () => ({
        day: '2026-01-01',
        account: 'o',
        reserved: 1,
        cost: 1,
        at: now - 100 * DAY,
      })),
    );
    const l = await createLedger(db, () => now, plan());
    seen.length = 0;
    await l.reserve('o', 1);
    expect(await count(db, 'test_spend')).toBe(1);
    const deletes = seen.flatMap((q, i) => (q.startsWith('DELETE') ? [i] : []));
    expect(deletes.length).toBeGreaterThanOrEqual(3);
    expect(deletes.at(-1)).toBeLessThan(seen.indexOf('guard'));
  });

  it('tries a settlement again when the database is briefly away', async () => {
    const { failing, onQuery } = breaker(
      /^UPDATE test_spend/,
      () => new StoreError('unknown', 'Lost'),
    );
    const l = await createLedger(await store({ onQuery }), Date.now, plan());
    const id = (await l.reserve('o', 50))!;
    Object.assign(failing, { on: true, left: 1 });
    await l.settle(id, 10);
    expect(await l.spend()).toMatchObject({ spent: 10, reserved: 0 });
  });

  it('logs a settlement it cannot write and writes it before reserving again', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { failing, onQuery } = breaker(/^UPDATE test_spend/);
    const l = await createLedger(await store({ onQuery }), Date.now, plan());
    const id = (await l.reserve('o', 50))!;
    failing.on = true;
    await expect(l.settle(id, 12)).rejects.toThrow('Down');
    expect(String(log.mock.calls[0][0])).toContain(`call ${id} in the test ledger at 12`);
    expect(await l.spend()).toMatchObject({ spent: 0, reserved: 50 });
    await expect(l.reserve('o', 1)).rejects.toThrow('Down');
    failing.on = false;
    expect(await l.reserve('o', 80)).not.toBeNull();
    expect(await l.spend()).toMatchObject({ spent: 12, reserved: 80 });
  });
});

describe('credits storage', () => {
  const now = () => Date.parse('2026-12-01T03:00:00Z');
  const open = (db: Store, refunds = 1) =>
    createCredits(db, { cap: async () => 100 * MICROS, refunds, now });
  const hold = (c: Awaited<ReturnType<typeof open>>, ref: string) =>
    c.reserve('x', 200 * CREDIT, 10 * CREDIT, ref);
  const kind = (db: Store, k: string) => count(db, `assist_credits WHERE kind = '${k}'`);

  it('grants a month once under concurrent reads', async () => {
    const db = await overlapping();
    const c = await open(db);
    await c.confirm('x');
    const all = await times(5, () => c.credits('x'));
    expect(all.map((a) => a.left)).toEqual([500, 500, 500, 500, 500]);
    expect(await kind(db, 'grant')).toBe(1);
  });

  it("holds concurrent charges to the day's limit and charges each call once", async () => {
    const db = await overlapping();
    const c = await open(db);
    const ids = await times(4, (i) => hold(c, `r${i}`));
    await Promise.all(
      ids.flatMap((id) => [c.settle(id!, 60 * CREDIT), c.settle(id!, 60 * CREDIT)]),
    );
    expect(await c.credits('x')).toMatchObject({ left: 350, today: 0 });
    expect(await kind(db, 'spend')).toBe(3);
  });

  it('refunds once and within the daily allowance under concurrent calls', async () => {
    const db = await overlapping();
    const c = await open(db);
    for (const ref of ['a', 'b', 'c', 'd']) await c.settle((await hold(c, ref))!, 10 * CREDIT);
    await times(4, () => c.finish('x', 'a', 'broken'));
    expect(await kind(db, 'refund')).toBe(1);
    const d = await open(db, 2);
    await Promise.all(['b', 'c', 'd'].map((ref) => d.finish('x', ref, 'failed')));
    expect(await kind(db, 'refund')).toBe(2);
    expect((await d.credits('x')).left).toBe(480);
  });

  it('keeps a charge that failed to write and refunds it with its request', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { failing, onQuery } = breaker(/^INSERT INTO assist_credits/);
    const db = await store({ onQuery });
    const c = await open(db);
    const id = (await hold(c, 'a'))!;
    failing.on = true;
    await expect(c.settle(id, 20 * CREDIT)).rejects.toThrow('Down');
    // Neither half was written.
    expect(await c.spend()).toMatchObject({ spent: 0, reserved: 200 * CREDIT });
    await expect(c.finish('x', 'a', 'broken')).rejects.toThrow('Down');
    failing.on = false;
    expect(await c.cost('a')).toBe(20);
    expect(await c.finish('x', 'a', 'broken')).toBe(0);
    expect(await kind(db, 'spend')).toBe(1);
    expect((await c.credits('x')).left).toBe(500);
  });
});
