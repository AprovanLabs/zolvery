// What every adapter must do. Runs on SQLite offline, and on Postgres or DSQL on request.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { BUDGET } from '../config';
import { isStoreError } from './errors';
import { migrateAll } from './migrate';
import type { PostgresAdapter } from './postgres';
import { deriveSchema } from './schema';
import { createStore, inBatches, insertRows, pause, type Step, type Store } from './store';
import { type Backend, featureScopes } from './testing';

const FIRST = `
  CREATE TABLE people (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    score REAL NOT NULL DEFAULT 0,
    at INTEGER NOT NULL,
    note TEXT
  );
  CREATE INDEX people_at ON people (at) WHERE note IS NULL;
  CREATE TABLE notes (
    id INTEGER PRIMARY KEY,
    person TEXT NOT NULL REFERENCES people (id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('a', 'b')),
    body TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE pairs (a TEXT NOT NULL, b INTEGER NOT NULL, PRIMARY KEY (a, b));
  CREATE TABLE seeded (k TEXT PRIMARY KEY, v INTEGER NOT NULL);
  INSERT INTO seeded VALUES ('one', 1), ('two', 2);
`;

const LATER: Step[] = [
  `ALTER TABLE people ADD COLUMN level INTEGER NOT NULL DEFAULT 3;
   ALTER TABLE pairs ADD COLUMN tag TEXT DEFAULT 'x';
   DROP INDEX people_at;
   CREATE INDEX people_level ON people (level, at);
   CREATE TABLE extra (id TEXT PRIMARY KEY, person TEXT REFERENCES people (id));`,
  {
    sql: 'UPDATE seeded SET v = v + 10',
    dsql: [
      {
        batch:
          'UPDATE seeded SET v = v + 10 WHERE k IN (SELECT k FROM seeded WHERE v < 10 LIMIT ?)',
      },
    ],
  },
  'DROP TABLE extra; ALTER TABLE pairs DROP COLUMN tag;',
];

const NOW = 1_798_000_000_000;
const SLOW = 20 * 60_000;

export function adapterSuite(name: string, make: () => Promise<Backend>) {
  describe(`${name} adapter`, () => {
    let backend: Backend;
    let db: Store;
    const person = (id: string, s = db) =>
      s.run('INSERT INTO people (id, name, at) VALUES (?, ?, ?)', id, `n-${id}`, NOW);
    const count = async (t = 'people') =>
      (await db.get<{ n: number }>(`SELECT count(*) AS n FROM ${t}`))!.n;

    beforeAll(async () => {
      backend = await make();
      db = backend.store();
      await db.migrate('suite', [FIRST]);
    }, SLOW);
    afterAll(async () => {
      await backend?.drop();
    }, SLOW);
    beforeEach(async () => {
      await db.run('DELETE FROM people');
      await db.run('DELETE FROM pairs');
    });

    it('reads and writes values', async () => {
      expect(await person('p')).toEqual({ changes: 1 });
      await db.run('UPDATE people SET score = ?, note = ? WHERE id = ?', 1.5, 'héllo ✓', 'p');
      expect(await db.get('SELECT * FROM people')).toEqual({
        id: 'p',
        name: 'n-p',
        score: 1.5,
        at: NOW,
        note: 'héllo ✓',
      });
      expect(await db.get('SELECT id FROM people WHERE id = ?', 'none')).toBeUndefined();
      expect(
        await db.get(
          'SELECT count(*) AS n, sum(at) AS s, max(at) AS m, CASE WHEN note IS NOT NULL THEN 1 ELSE 0 END AS f FROM people GROUP BY note',
        ),
      ).toEqual({ n: 1, s: NOW, m: NOW, f: 1 });
      expect(await db.get('SELECT sum(at) AS s FROM people WHERE at < ?', 0)).toEqual({ s: null });
      expect(await db.all('SELECT id FROM people WHERE note IS DISTINCT FROM ?', null)).toEqual([
        { id: 'p' },
      ]);
      expect(await db.all('SELECT id FROM people ORDER BY at LIMIT ? OFFSET ?', 5, 0)).toEqual([
        { id: 'p' },
      ]);
      expect(await db.get("SELECT '?' AS q, substr(name, 1, 2) AS s FROM people")).toEqual({
        q: '?',
        s: 'n-',
      });
    });

    it('keeps seeded rows and numbers identities', async () => {
      expect(await db.all('SELECT k, v FROM seeded ORDER BY k')).toEqual([
        { k: 'one', v: 1 },
        { k: 'two', v: 2 },
      ]);
      await person('p');
      const add = () =>
        db.get<{ id: number }>("INSERT INTO notes (person, kind) VALUES ('p', 'a') RETURNING id");
      const a = (await add())!.id;
      const b = (await add())!.id;
      expect(typeof a).toBe('number');
      expect(b).toBeGreaterThan(a);
      await db.run('DELETE FROM people');
      expect(await count('notes')).toBe(0);
    });

    it('upserts and reports broken constraints', async () => {
      await person('p');
      await expect(person('p')).rejects.toMatchObject({ kind: 'constraint' });
      await expect(
        db.run("INSERT INTO notes (person, kind) VALUES ('nobody', 'a')"),
      ).rejects.toMatchObject({ kind: 'constraint' });
      await expect(
        db.run("INSERT INTO notes (person, kind) VALUES ('p', 'z')"),
      ).rejects.toMatchObject({ kind: 'constraint' });
      expect(
        await db.run(
          'INSERT INTO people (id, name, at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
          'p',
          'other',
          1,
        ),
      ).toEqual({ changes: 0 });
      await db.run(
        'INSERT INTO people (id, name, at) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET at = people.at + excluded.at',
        'p',
        'other',
        5,
      );
      expect(await db.get('SELECT at FROM people')).toEqual({ at: NOW + 5 });
    });

    it('fills in lists', async () => {
      await person('a');
      await person('b');
      const ids = async (where: string, list: (string | number)[]) =>
        (
          await db.all<{ id: string }>(`SELECT id FROM people p WHERE ${where} ORDER BY id`, list)
        ).map((r) => r.id);
      expect(await ids('id IN (?)', ['a', 'c'])).toEqual(['a']);
      expect(await ids('p.id NOT IN (?)', ['a'])).toEqual(['b']);
      expect(await ids('at IN (?)', [NOW])).toEqual(['a', 'b']);
      expect(await ids('at IN (?)', [])).toEqual([]);
      expect(await ids('p.at NOT IN (?)', [])).toEqual(['a', 'b']);
      expect(await ids('lower(id) NOT IN (?)', [])).toEqual(['a', 'b']);
    });

    it('commits and rolls back nested transactions', async () => {
      const seen: string[] = [];
      const out = await db.tx(async () => {
        await person('a');
        await db.tx(async () => {
          await pause(1);
          await person('b');
          db.afterCommit(async () => {
            seen.push(`after ${await count()}`);
          });
        });
        expect(await count()).toBe(2);
        return 7;
      });
      expect(out).toBe(7);
      expect(seen).toEqual(['after 2']);
      await expect(
        db.tx(async () => {
          await person('c');
          db.afterCommit(() => seen.push('never'));
          await db.tx(() => {
            throw new Error('no');
          });
        }),
      ).rejects.toThrow('no');
      expect(await count()).toBe(2);
      expect(seen).toHaveLength(1);
      db.afterCommit(() => seen.push('now'));
      expect(seen[1]).toBe('now');
    });

    it('keeps other callers out of a transaction', async () => {
      let late: Promise<number> | undefined;
      await db
        .tx(async () => {
          await person('a');
          late = pause(30).then(() => count());
          throw new Error('no');
        })
        .catch(() => {});
      expect(await late).toBe(0);
      const t = db.tx(async () => {
        await person('b');
        await pause(10);
      });
      const outside = db.tx(() => count());
      await t;
      expect(await outside).toBe(1);
    });

    it('holds a guarded limit under concurrent callers', async () => {
      const s = backend.store({ queue: false });
      await Promise.all(
        Array.from({ length: 4 }, (_, i) =>
          s.tx(async () => {
            await s.guard('people');
            const { n } = (await s.get<{ n: number }>('SELECT count(*) AS n FROM people'))!;
            await pause(5);
            if (n < 2) await person(`p${i}`, s);
          }),
        ),
      );
      expect(await count()).toBe(2);
      await s.close();
    });

    it('writes many rows and works in batches', async () => {
      const rows = Array.from({ length: BUDGET.db.batchRows + 20 }, (_, i) => ({ a: 'k', b: i }));
      expect(await insertRows(db, 'pairs', rows)).toEqual({ changes: rows.length });
      expect(await insertRows(db, 'pairs', rows.slice(0, 5), { ignore: true })).toEqual({
        changes: 0,
      });
      let calls = 0;
      const gone = await inBatches(
        db,
        async (limit) => {
          calls++;
          return (await db.run('DELETE FROM pairs WHERE b IN (SELECT b FROM pairs LIMIT ?)', limit))
            .changes;
        },
        { size: 200 },
      );
      expect(gone).toBe(rows.length);
      expect(calls).toBe(3);
      await expect(db.tx(() => inBatches(db, async () => 0))).rejects.toThrow(/outside/);
    });

    it('reads in a read-only transaction', async () => {
      await person('a');
      const a = backend.adapter();
      const t = await a.begin({ readOnly: true });
      expect((await t.query('SELECT id FROM people', [], true)).rows).toEqual([{ id: 'a' }]);
      await t.commit();
      await a.close();
    });

    it(
      'applies later steps to existing rows',
      async () => {
        await person('a');
        await insertRows(db, 'pairs', [
          { a: 'x', b: 1 },
          { a: 'x', b: 2 },
        ]);
        const two = backend.store();
        await two.migrate('suite', [FIRST, ...LATER.slice(0, 2)]);
        expect(await two.get('SELECT level FROM people')).toEqual({ level: 3 });
        expect(await two.all('SELECT tag FROM pairs')).toEqual([{ tag: 'x' }, { tag: 'x' }]);
        expect(await two.get('SELECT sum(v) AS v FROM seeded')).toEqual({ v: 23 });
        const err = await two.run('UPDATE people SET level = NULL').catch((e: unknown) => e);
        expect(isStoreError(err, 'constraint')).toBe(true);
        await two.run("INSERT INTO extra (id, person) VALUES ('e', 'a')");
        await two.close();

        const three = backend.store();
        await three.migrate('suite', [FIRST, ...LATER]);
        expect(await three.get('SELECT * FROM pairs WHERE b = 1')).toEqual({ a: 'x', b: 1 });
        await three.close();
        await expect(backend.store().migrate('suite', [FIRST])).rejects.toThrow(/newer/);
      },
      SLOW,
    );
  });
}

/** Builds the schema of every feature. `then` gets to use it before it is dropped. */
export function schemaSuite(
  name: string,
  make: () => Promise<Backend>,
  then?: (b: Backend) => Promise<void>,
) {
  describe(`${name} schema`, () => {
    it(
      'builds every feature and verifies it',
      async () => {
        const scopes = await featureScopes();
        const backend = await make();
        try {
          const a = backend.adapter() as PostgresAdapter;
          expect(await a.initialized()).toBe(false);
          expect(await a.pending(scopes)).toHaveLength(scopes.length);
          await migrateAll(a, scopes);
          expect(await a.pending(scopes)).toEqual([]);
          const check = backend.adapter({ migrations: 'verify' });
          await migrateAll(check, scopes);
          const [first] = scopes;
          await expect(
            check.migrate(first.scope, [...first.steps, 'CREATE TABLE zz (id TEXT PRIMARY KEY)']),
          ).rejects.toThrow(/behind/);
          const tables = [...deriveSchema(scopes).values()];
          const db = createStore(a);
          const built = await db.get<{ n: number }>(
            "SELECT count(*) AS n FROM information_schema.tables WHERE table_schema = ? AND table_type = 'BASE TABLE'",
            a.schema,
          );
          expect(built!.n).toBe(tables.length + 2);
          const seeded = await db.get<{ n: number }>('SELECT count(*) AS n FROM match_rules');
          expect(seeded!.n).toBeGreaterThan(0);
          await then?.(backend);
        } finally {
          await backend.drop();
        }
      },
      SLOW,
    );
  });
}
