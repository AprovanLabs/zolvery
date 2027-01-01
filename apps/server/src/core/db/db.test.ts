import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';
import { afterAll, describe, expect, it } from 'vitest';
import { presign } from '../aws';
import { BUDGET } from '../config';
import { BASELINE } from './baseline';
import { dbConfig, dsqlToken } from './dsql';
import { StoreError, type StoreErrorKind } from './errors';
import { Migrator, migrateAll, type Runner } from './migrate';
import { classify } from './postgres';
import { migrationText, scanFolder, scanSource } from './scan';
import { createIndex, createTable, Derivation, deriveSchema, type Scope } from './schema';
import { bind, clean, unportable } from './sql';
import { openSqliteStore, sqliteAdapter } from './sqlite';
import {
  type Adapter,
  createStore,
  insertRows,
  type MigrateOptions,
  type Step,
  stepSql,
} from './store';
import { adapterSuite } from './suite';
import { featureScopes, sqliteBackend } from './testing';
import { testStore } from './teststore';

const dir = mkdtempSync(join(tmpdir(), 'db-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

adapterSuite('sqlite', async () => sqliteBackend(join(dir, 'suite.db')));

const T = ['CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)'];

describe('engine', () => {
  /** A SQLite adapter whose commits fail as scripted. */
  const flaky = (script: StoreErrorKind[], where: 'commit' | 'query' = 'commit') => {
    const a = sqliteAdapter(':memory:');
    let begins = 0;
    const fail = () => {
      const k = script.shift();
      return k ? new StoreError(k, k) : null;
    };
    const adapter: Adapter = {
      ...a,
      async begin() {
        begins++;
        const t = await a.begin();
        return {
          ...t,
          async query(sql, p, rows) {
            const e = where === 'query' ? fail() : null;
            if (e) throw e;
            return t.query(sql, p, rows);
          },
          async commit() {
            const e = where === 'commit' ? fail() : null;
            if (e) {
              await t.rollback();
              throw e;
            }
            await t.commit();
          },
        };
      },
    };
    return { db: createStore(adapter, { retryMs: 0 }), begins: () => begins };
  };

  it('runs a transaction again after a conflict', async () => {
    const { db, begins } = flaky(['conflict', 'unavailable']);
    await db.migrate('t', T);
    let runs = 0;
    let effects = 0;
    await db.tx(async () => {
      runs++;
      await db.run("INSERT INTO t (v) VALUES ('a')");
      db.afterCommit(() => effects++);
    });
    expect([runs, begins(), effects]).toEqual([3, 3, 1]);
    expect(await db.all('SELECT v FROM t')).toHaveLength(1);
  });

  it('gives up after enough conflicts and never repeats an unknown commit', async () => {
    const many = flaky(Array(20).fill('conflict'));
    await expect(many.db.tx(() => 1)).rejects.toMatchObject({ kind: 'conflict' });
    expect(many.begins()).toBe(BUDGET.db.retries + 1);
    const lost = flaky(['unknown']);
    await expect(lost.db.tx(() => 1)).rejects.toMatchObject({ kind: 'unknown' });
    expect(lost.begins()).toBe(1);
  });

  it('retries a conflict the body swallowed', async () => {
    const { db, begins } = flaky(['conflict'], 'query');
    await db.tx(() => db.get('SELECT 1 AS x').catch(() => null));
    expect(begins()).toBe(2);
  });

  it('forces one conflict per transaction in tests and counts statements', async () => {
    let n = 0;
    let runs = 0;
    const db = openSqliteStore(':memory:', { conflicts: true, onQuery: () => n++ });
    await db.tx(async () => {
      runs++;
      await db.get('SELECT 1 AS x');
    });
    expect([runs, n]).toEqual([2, 2]);
    await db.close();
    await expect(db.get('SELECT 1 AS x')).rejects.toThrow(/closed/);
  });

  it("enforces DSQL's limits on SQLite", async () => {
    const db = openSqliteStore(':memory:', { limits: true, portable: true });
    await db.migrate('t', [
      'CREATE TABLE p (id INTEGER PRIMARY KEY); CREATE TABLE c (id INTEGER PRIMARY KEY, p INTEGER REFERENCES p (id) ON DELETE CASCADE, v TEXT)',
    ]);
    await db.run('INSERT INTO p (id) VALUES (1)');
    await insertRows(
      db,
      'c',
      Array.from({ length: BUDGET.db.txRows }, () => ({ p: 1 })),
    );
    await expect(db.run('DELETE FROM p')).rejects.toMatchObject({ kind: 'limit' });
    await expect(
      db.tx(() => db.run('DELETE FROM c').then(() => db.run('DELETE FROM p'))),
    ).rejects.toMatchObject({ kind: 'limit' });
    expect(await db.get('SELECT count(*) AS n FROM c')).toEqual({ n: BUDGET.db.txRows });
    await expect(
      db.run('INSERT INTO c (v) VALUES (?)', 'x'.repeat(BUDGET.db.valueBytes + 1)),
    ).rejects.toMatchObject({ kind: 'limit' });
    await expect(db.all('SELECT rowid FROM c')).rejects.toThrow(/portable/);
  });

  it('holds every feature test to the rules', async () => {
    const db = await testStore();
    await db.migrate('s', ['CREATE TABLE fresh (id INTEGER PRIMARY KEY)']);
    let tries = 0;
    await db.tx(async () => {
      tries++;
      await db.run('INSERT INTO fresh (id) VALUES (1)');
    });
    expect(tries).toBe(2);
    await expect(db.run('INSERT INTO fresh VALUES (2)')).rejects.toThrow(/portable/);
    await db.close();
  });
});

describe('sql', () => {
  it('numbers placeholders outside strings', () => {
    expect(bind("SELECT '?', a FROM t WHERE a = ? AND b IN (?)", [1, [2, 3]], true)).toEqual({
      sql: "SELECT '?', a FROM t WHERE a = $1 AND b IN ($2, $3)",
      params: [1, 2, 3],
    });
    expect(
      bind('SELECT 1 FROM t WHERE (a) IN (?) AND b = ?', [[], 1]).sql.replace(/ +/g, ' '),
    ).toBe('SELECT 1 FROM t WHERE (1 = 0) AND b = ?');
    expect(() => bind('SELECT ?', [[1]])).toThrow(/IN/);
  });

  it('cleans text', () => {
    expect(clean('a\0b\ud800')).toBe('a\ufffdb\ufffd');
  });

  it('spots SQL only SQLite accepts', () => {
    for (const sql of [
      'INSERT OR IGNORE INTO t (a) VALUES (?)',
      'SELECT rowid FROM t',
      'SELECT a FROM t WHERE a IN (SELECT value FROM json_each(?))',
      'SELECT a FROM t LIMIT -1 OFFSET ?',
      'SELECT max(a, 1) FROM t',
      'SELECT a FROM t WHERE a IS NOT ?',
      'SELECT a FROM t WHERE (? IS NULL OR a = ?)',
      'SELECT a FROM t WHERE a = 1 OR ?',
      'SELECT a AS lastAt FROM t',
      'INSERT INTO t VALUES (?)',
      'SELECT EXISTS (SELECT 1 FROM t) AS x',
      'SELECT a IS NOT NULL AS x FROM t',
    ])
      expect(unportable(sql), sql).not.toEqual([]);
    for (const sql of [
      "SELECT max(a) AS m, 'rowid' AS r FROM t WHERE a IS NOT NULL AND b = ?",
      'SELECT a FROM t WHERE EXISTS (SELECT 1 FROM u) AND b IS DISTINCT FROM ?',
      'SELECT CASE WHEN a > ? THEN 1 ELSE 0 END AS x, CAST(a AS INTEGER) AS y FROM t',
      'SELECT a FROM t WHERE a BETWEEN ? AND ? ORDER BY a',
      'INSERT INTO t (a) VALUES (?) ON CONFLICT (a) DO UPDATE SET a = excluded.a',
    ])
      expect(unportable(sql), sql).toEqual([]);
  });

  it('finds SQL in source and skips migrations', () => {
    const src = `const m = 'INSERT OR IGNORE INTO t SELECT 1';
      db.all(\`SELECT rowid FROM \${t} WHERE a = ?\`); const s = 'Select a game';`;
    expect(scanSource('f.ts', src, 'INSERT OR IGNORE INTO t SELECT 1')).toHaveLength(1);
  });

  it('is portable in every folder', async () => {
    const root = join(import.meta.dirname, '../..');
    const migrations = migrationText((await featureScopes()).flatMap((s) => s.steps.map(stepSql)));
    const found = readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .flatMap((d) => scanFolder(root, d.name, migrations));
    expect(found).toEqual([]);
  });
});

describe('schema', () => {
  it('keeps the baseline frozen', () => {
    const digest = createHash('sha256')
      .update(JSON.stringify(Object.entries(BASELINE).sort()))
      .digest('hex');
    // A live DSQL database applies later steps one at a time. Give them a `dsql` form.
    expect(digest.slice(0, 16)).toBe('00df73b3b88f6f25');
  });

  it('derives every feature and every step after the baseline', async () => {
    const d = new Derivation();
    for (const { scope, steps } of await featureScopes()) {
      const base = BASELINE[scope] ?? 0;
      expect(steps.length, scope).toBeGreaterThanOrEqual(base);
      d.baseline(steps.slice(0, base), 'dsql');
      for (let i = base; i < steps.length; i++) d.step(steps[i], 'dsql', `${scope}[${i}]`);
    }
    expect(d.schema().size).toBeGreaterThan(0);
    d.close();
  });

  it('writes DSQL', () => {
    const s = deriveSchema([
      {
        scope: 's',
        steps: [
          `CREATE TABLE a (id INTEGER PRIMARY KEY AUTOINCREMENT, r REAL NOT NULL DEFAULT 0, k TEXT UNIQUE CHECK (k != 'x'));
           CREATE TABLE b (a INTEGER REFERENCES a ON DELETE CASCADE, n INTEGER, PRIMARY KEY (a, n));
           CREATE INDEX b_n ON b (n DESC, a) WHERE n > 0;`,
        ],
      },
    ]);
    expect(createTable(s.get('a')!, 'dsql')).toBe(
      "CREATE TABLE IF NOT EXISTS a (id bigint GENERATED BY DEFAULT AS IDENTITY (CACHE 1) NOT NULL, r double precision NOT NULL DEFAULT 0, k text, PRIMARY KEY (id), UNIQUE (k), CHECK (k != 'x'))",
    );
    const b = s.get('b')!;
    expect(createTable(b, 'dsql')).toContain('FOREIGN KEY (a) REFERENCES a (id) ON DELETE CASCADE');
    expect(createIndex(b, b.indexes[0], 'dsql')).toBe(
      'CREATE INDEX ASYNC IF NOT EXISTS b_n ON b (n, a) WHERE n > 0',
    );
  });

  it('asks for a dsql form when a step rewrites rows', () => {
    const d = new Derivation();
    d.baseline(T, 'dsql');
    expect(() => d.step("UPDATE t SET v = ''", 'dsql', 's[1]')).toThrow(/dsql form/);
    expect(
      d.step({ sql: "UPDATE t SET v = ''", dsql: ["UPDATE t SET v = ''"] }, 'dsql', 's[2]'),
    ).toEqual([{ run: "UPDATE t SET v = ''" }]);
    expect(
      d.step({ sql: 'SELECT 1', dsql: ['CREATE INDEX i ON t (v)'], whole: true }, 'dsql', 's[3]'),
    ).toEqual([{ ddl: 'CREATE INDEX ASYNC i ON t (v)', index: 'i' }]);
    const ops = d.step('ALTER TABLE t ADD COLUMN n INTEGER NOT NULL DEFAULT 0', 'dsql', 's[4]');
    expect(ops.at(-1)).toEqual({ ddl: 'ALTER TABLE ASYNC t VALIDATE CONSTRAINT t_n_set' });
  });

  it('keeps the columns that readers of backups rely on', async () => {
    const pinned: Record<string, string> = {
      players:
        'id subject email name name_key named maker moderator created hidden terms terms_at guest',
      maker_games:
        'id owner name slug live hidden parent parent_slug seq files digest created updated listed draft_icon',
      maker_versions:
        'game number version note reset published digest source manifest rules frame headers guide icon icon_type approved',
      maker_retired: 'slug',
      daily_content: 'game series key title added backfill content',
      supply_batches: 'id game title per at',
      supply_items: 'id game batch fact hash state grp level shown content day error band',
      generate_days:
        'game series key title added backfill status tries error content version stale model next at batch hash supplied',
      archive_starts: 'game day origin built',
      unlisted_games: 'slug at',
      discovery_games: 'id owner slug meta proposed at curation',
    };
    const s = deriveSchema(await featureScopes());
    for (const [table, cols] of Object.entries(pinned))
      expect(
        s.get(table)?.columns.map((c) => c.name),
        table,
      ).toEqual(expect.arrayContaining(cols.split(' ')));
  });
});

describe('dsql', () => {
  const env = {
    ZOLVERY_DB: 'dsql',
    ZOLVERY_DSQL_ENDPOINT: 'abc123.dsql.us-east-2.on.aws',
    AWS_ACCESS_KEY_ID: 'AKIDEXAMPLE',
    AWS_SECRET_ACCESS_KEY: 'secret',
  };

  it('reads its settings', () => {
    expect(dbConfig({})).toEqual({ kind: 'sqlite' });
    expect(dbConfig(env)).toMatchObject({
      region: 'us-east-2',
      user: 'zolvery',
      schema: 'zolvery',
    });
    expect(() => dbConfig({ ZOLVERY_DSQL_ENDPOINT: 'x' })).toThrow(/ZOLVERY_DB/);
    expect(() => dbConfig({ ...env, ZOLVERY_DSQL_ENDPOINT: 'example.com' })).toThrow(/ENDPOINT/);
    expect(() => dbConfig({ ...env, AWS_SECRET_ACCESS_KEY: '' })).toThrow(/AWS/);
    expect(() => dbConfig({ ...env, ZOLVERY_DSQL_SCHEMA: 'a;b' })).toThrow(/SCHEMA/);
  });

  it("matches AWS's example signature", () => {
    const q = presign(
      'examplebucket.s3.amazonaws.com',
      '/test.txt',
      {},
      { keyId: 'AKIAIOSFODNN7EXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' },
      'us-east-1',
      's3',
      86400,
      new Date('2013-05-24T00:00:00Z'),
      'UNSIGNED-PAYLOAD',
    );
    expect(q).toContain(
      'X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404',
    );
    const c = dbConfig({ ...env, AWS_SESSION_TOKEN: 'a/b' });
    if (c.kind !== 'dsql') throw new Error();
    expect(dsqlToken(c, new Date('2026-12-31T00:00:00Z'))).toBe(
      'abc123.dsql.us-east-2.on.aws/?Action=DbConnect&X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIDEXAMPLE%2F20261231%2Fus-east-2%2Fdsql%2Faws4_request&X-Amz-Date=20261231T000000Z&X-Amz-Expires=900&X-Amz-Security-Token=a%2Fb&X-Amz-SignedHeaders=host&X-Amz-Signature=aed2ed051ce29a5eface4706b98e0c64624c1e06fbf1356a3adf219256a7b806',
    );
  });

  it('classifies errors', () => {
    const kind = (code: string | undefined, phase: 'statement' | 'commit', message = 'm') =>
      (
        classify(
          Object.assign(new Error(message), code ? { code, severity: 'ERROR' } : {}),
          phase,
        ) as StoreError
      ).kind;
    expect(kind('40001', 'commit')).toBe('conflict');
    expect(kind('54000', 'statement')).toBe('limit');
    expect(kind('23505', 'statement')).toBe('constraint');
    expect(kind('XX000', 'statement', 'server unavailable')).toBe('unavailable');
    expect(kind('XX000', 'commit', 'server unavailable')).toBe('unknown');
    expect(kind(undefined, 'statement')).toBe('unavailable');
    expect(kind(undefined, 'commit')).toBe('unknown');
    expect(kind('42601', 'statement')).toBeUndefined();
  });
});

describe('migrations on DSQL', () => {
  /** Records statements and keeps only the progress table and index builds. */
  const fake = () => {
    const rows = new Map<string, Record<string, unknown>>();
    const log: string[] = [];
    const waits: string[][] = [];
    const state = { stopAt: '', valid: 1, crowded: 0, left: false };
    const indexes = new Set<string>();
    const query: Runner['query'] = async (sql, p = []) => {
      if (sql.startsWith('SELECT scope')) return { rows: [...rows.values()], changes: 0 };
      if (sql.startsWith('INSERT INTO migrations')) {
        rows.set(String(p[0]), { scope: p[0], applied: p[1], target: p[2], done: p[3] });
        return { rows: [], changes: 1 };
      }
      if (sql.startsWith('UPDATE migrations')) {
        for (const k of p) {
          const r = rows.get(String(k))!;
          rows.set(String(k), { ...r, applied: r.target, done: 0 });
        }
        return { rows: [], changes: p.length };
      }
      if (sql.includes("status IN ('submitted'"))
        return { rows: state.left ? [{ job_id: 'old' }] : [], changes: 0 };
      if (sql.includes('FROM sys.jobs')) {
        waits.push(p.map(String));
        log.push('WAIT');
        if (state.left && p.includes('old')) state.valid = 1;
        return { rows: p.map((job_id) => ({ job_id, status: 'completed' })), changes: 0 };
      }
      if (sql.includes('FROM pg_index'))
        return { rows: p.slice(1).map((name) => ({ name, valid: state.valid })), changes: 0 };
      if (sql.startsWith('SELECT')) return { rows: [], changes: 0 };
      if (state.stopAt && sql.includes(state.stopAt)) throw new Error('stopped');
      const index = /INDEX ASYNC IF NOT EXISTS (\w+)/.exec(sql)?.[1];
      if (index && state.crowded && indexes.size >= state.crowded && !waits.length)
        throw new StoreError('limit', 'busy');
      log.push(sql);
      if (index && indexes.has(index)) return { rows: [], changes: 0 };
      if (index) indexes.add(index);
      return { rows: sql.includes('ASYNC') ? [{ job_id: `j${log.length}` }] : [], changes: 0 };
    };
    const r: Runner = { flavor: 'dsql', schema: 's', query, atomic: (w) => w(query) };
    const all = async (scopes: Scope[], o?: MigrateOptions) => {
      log.length = 0;
      waits.length = 0;
      await new Migrator(r).migrateAll(scopes, o);
      return log.filter((l) => !/migrations|store_guards/.test(l));
    };
    const run = async (steps: Step[]) =>
      (await all([{ scope: 's', steps }])).filter((l) => l !== 'WAIT');
    return { rows, state, run, all, waits };
  };
  const steps = [
    'CREATE TABLE a (id TEXT PRIMARY KEY); CREATE TABLE b (id TEXT PRIMARY KEY); CREATE INDEX b_i ON b (id)',
    'ALTER TABLE a ADD COLUMN n INTEGER',
  ];

  it('resumes an interrupted first build, then applies newer steps', async () => {
    const f = fake();
    f.state.stopAt = 'EXISTS b ';
    await expect(f.run(steps.slice(0, 1))).rejects.toThrow('stopped');
    f.state.stopAt = '';
    const log = await f.run(steps);
    expect(log.map((l) => l.split(' ').slice(0, 3).join(' '))).toEqual([
      'CREATE TABLE IF',
      'CREATE INDEX ASYNC',
      'ALTER TABLE a',
    ]);
    expect(f.rows.get('s')).toMatchObject({ applied: 2, done: 0 });
    expect(await f.run(steps)).toEqual([]);
  });

  it('records a later step before its first statement', async () => {
    const f = fake();
    await f.run(steps.slice(0, 1));
    f.state.stopAt = 'ALTER TABLE a';
    await expect(f.run(steps)).rejects.toThrow('stopped');
    expect(f.rows.get('s')).toMatchObject({ applied: 1, target: 2, done: 0 });
    await expect(f.run(steps.slice(0, 1))).rejects.toThrow(/newer/);
    f.state.stopAt = '';
    expect(await f.run(steps)).toHaveLength(1);
    expect(f.rows.get('s')).toMatchObject({ applied: 2, target: 2, done: 0 });
  });

  it('fails on an invalid index', async () => {
    const f = fake();
    f.state.valid = 0;
    await expect(f.run(steps)).rejects.toThrow(/invalid/);
    expect(f.rows.get('s')).toMatchObject({ applied: 0 });
  });

  const table = (t: string, more = ''): Scope => ({
    scope: t,
    steps: [
      `CREATE TABLE ${t} (id TEXT PRIMARY KEY, v TEXT ${more}); CREATE INDEX ${t}_v ON ${t} (v); INSERT INTO ${t} (id) VALUES ('x')`,
    ],
  });

  it('starts the index builds of every scope and waits once', async () => {
    const f = fake();
    const scopes = await featureScopes();
    const count = [...deriveSchema(scopes).values()].reduce((n, t) => n + t.indexes.length, 0);
    const told: string[] = [];
    let left = 0;
    const log = await f.all(scopes, {
      starting: (s) => told.push(s),
      waiting: (n) => {
        left = n;
      },
    });
    expect(told).toEqual(scopes.map((s) => s.scope));
    expect(left).toBe(count);
    expect(f.waits.map((w) => w.length)).toEqual([count]);
    expect(log.at(-1)).toBe('WAIT');
    for (const s of scopes)
      expect(f.rows.get(s.scope)).toMatchObject({ applied: s.steps.length, done: 0 });
  });

  it('resumes builds cut short across scopes', async () => {
    const f = fake();
    const scopes = [table('a'), table('b', 'REFERENCES a (id)'), table('c')];
    f.state.stopAt = 'EXISTS c ';
    await expect(f.all(scopes)).rejects.toThrow('stopped');
    expect(f.rows.get('a')).toMatchObject({ applied: 0, target: 1, done: 2 });
    f.state.stopAt = '';
    f.state.valid = 0;
    f.state.left = true;
    const log = await f.all(scopes);
    expect(log.filter((l) => l.startsWith('CREATE TABLE'))).toHaveLength(1);
    expect(f.waits[1]).toEqual(['old']);
    for (const s of scopes) expect(f.rows.get(s.scope)).toMatchObject({ applied: 1, done: 0 });
  });

  it('waits early only for builds a later statement depends on', async () => {
    const f = fake();
    const one = (t: string, ...more: Step[]): Scope => ({
      scope: t,
      steps: [`CREATE TABLE ${t} (id TEXT PRIMARY KEY, v TEXT)`, ...more],
    });
    await f.all([one('a'), one('b'), one('c')]);
    const log = await f.all([
      one('a', 'CREATE INDEX a_v ON a (v); ALTER TABLE a ADD COLUMN n INTEGER NOT NULL DEFAULT 0'),
      one('b', 'CREATE INDEX b_v ON b (v)'),
      one('c', 'ALTER TABLE c ADD COLUMN n INTEGER; DROP TABLE b'),
      one('d', 'ALTER TABLE d ADD COLUMN n INTEGER'),
    ]);
    const short = log.map((l) => l.split(' ').slice(0, 5).join(' '));
    expect(short.filter((l) => l === 'WAIT')).toHaveLength(2);
    expect(short[short.indexOf('DROP TABLE IF EXISTS b') - 1]).toBe('WAIT');
    expect(f.waits.map((w) => w.length)).toEqual([1, 2]);
    for (const t of ['a', 'b', 'c', 'd'])
      expect(f.rows.get(t)).toMatchObject({ applied: 2, target: 2, done: 0 });
  });

  it('lets running builds finish when another is turned away', async () => {
    const f = fake();
    f.state.crowded = 1;
    await f.all([table('a'), table('b')]);
    expect(f.waits).toHaveLength(2);
  });

  it('migrates scope by scope where the adapter has no faster way', async () => {
    const a = sqliteAdapter(':memory:');
    const told: string[] = [];
    await migrateAll(a, [table('a'), table('b')], { starting: (s) => told.push(s) });
    expect(told).toEqual(['a', 'b']);
    expect((await a.query('SELECT id FROM b', [], true)).rows).toHaveLength(1);
    await a.close();
  });

  it('answers migrate in zolvery-backup without exiting 2', async () => {
    const cli = join(dir, 'backup.mjs');
    await build({
      entryPoints: [join(import.meta.dirname, '../../../../../deploy/backup-cli.ts')],
      outfile: cli,
      bundle: true,
      platform: 'node',
      format: 'esm',
      external: ['esbuild', 'pg-native'],
      banner: {
        js: "import{createRequire as __cr}from'node:module';const require=__cr(import.meta.url);",
      },
      logLevel: 'silent',
    });
    const run = (env: NodeJS.ProcessEnv, ...args: string[]) =>
      spawnSync(process.execPath, [cli, 'migrate', ...args], {
        env: { PATH: process.env.PATH, DATA_DIR: dir, ...env },
        encoding: 'utf8',
      });
    const local = run({}, '--yes');
    expect(local.status).toBe(0);
    expect(local.stderr).toMatch(/Nothing to migrate/);
    expect(run({ ZOLVERY_DB: 'dsql' }).status).toBe(1);
  });
});
