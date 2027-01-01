// Copying, backup, restore, and migration against one remote database and bucket.
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { PassThrough, Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createBackup,
  migrateRemote,
  type Remote,
  restoreBackup,
} from '../../../../../../deploy/backup';
import { command } from '../../../../../../deploy/command';
import { BUDGET } from '../../config';
import { JOURNAL_FILE, openJournal } from '../../journal';
import { diskStorage, storageOver } from '../../storage';
import { type S3Config, s3Backend } from '../../storage/s3';
import { DB_FILE, SWAPPING, WORK_DIR } from '../../store';
import { copyInto, copyOut, interrupted, localSums } from '../copy';
import { type PostgresAdapter, postgresAdapter } from '../postgres';
import { MARKER, openData, type Placement, type RemoteDb, s3Mirror } from '../remote';
import type { Scope } from '../schema';
import { createStore } from '../store';
import { breaking, build, populate } from './testing';

export const FIXTURE = join(
  import.meta.dirname,
  '../../../../../../deploy/fixtures/before-remote.tar.gz',
);
export const LEGACY: Scope = {
  scope: 'legacy',
  steps: ['CREATE TABLE legacy (id INTEGER PRIMARY KEY, v TEXT NOT NULL)'],
};

/** Shapes the features' own schema may lack: composite keys, reals, no key, a later step. */
export const EXTRA: Scope = {
  scope: 'ops_extra',
  steps: [
    `CREATE TABLE ops_parent (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, score REAL);
     CREATE INDEX ops_parent_score ON ops_parent (score);
     CREATE TABLE ops_child (parent INTEGER NOT NULL REFERENCES ops_parent (id) ON DELETE CASCADE,
       k TEXT NOT NULL, body TEXT, PRIMARY KEY (parent, k));
     CREATE TABLE ops_loose (v TEXT NOT NULL);
     INSERT INTO ops_loose VALUES ('seed');`,
  ],
};
const LATER: Scope = {
  scope: 'ops_extra',
  steps: [...EXTRA.steps, 'ALTER TABLE ops_child ADD COLUMN n INTEGER NOT NULL DEFAULT 4'],
};

export async function save(dir: string, r?: Remote | null) {
  const out = new PassThrough();
  const bytes = buffer(out);
  bytes.catch(() => {});
  const manifest = await createBackup(dir, out, r);
  return { bytes: await bytes, manifest };
}
export const load = (dir: string, bytes: Buffer, r?: Remote | null, apply = true) =>
  restoreBackup(dir, Readable.from([bytes]), apply, r);

export function exec(file: string, sql: string, ...params: (string | number)[]) {
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA foreign_keys = OFF');
    db.prepare(sql).run(...params);
  } finally {
    db.close();
  }
}

export interface Target {
  db: RemoteDb;
  files: S3Config;
  drop(): Promise<void>;
}

/** The steps share one database and run in order, so that the schema is built once. */
export function opsSuite(
  name: string,
  make: () => Promise<Target>,
  features: () => Promise<Scope[]>,
  o: { rows?: number; ms?: number } = {},
) {
  const ms = o.ms ?? 20_000;
  const rows = o.rows ?? BUDGET.db.batchRows * 2 + 7;

  describe(`operations on ${name}`, () => {
    let target: Target;
    let root: string;
    let scopes: Scope[];
    let r: Remote;
    let a: PostgresAdapter;
    let archive: Buffer;
    let hash: string;
    const at = (n: string) => join(root, n);
    const open = (db: RemoteDb, migrations: 'apply' | 'verify' = 'apply') =>
      (db.open ?? postgresAdapter)({ ...db, migrations });
    const files = () => storageOver(s3Backend(target.files), at('live'));
    const count = async (t: string) =>
      Number((await a.query(`SELECT count(*) AS n FROM ${t}`, [], true)).rows[0].n);

    beforeAll(async () => {
      root = await mkdtemp(join(tmpdir(), 'ops-'));
      target = await make();
      scopes = [...(await features()), EXTRA];
      r = { placement: { db: target.db, files: target.files }, scopes };
      a = open(target.db);

      const file = join(at('source'), DB_FILE);
      build(file, scopes);
      populate(file, scopes);
      const db = new DatabaseSync(file);
      db.exec('DELETE FROM ops_child; DELETE FROM ops_parent; DELETE FROM ops_loose; BEGIN');
      db.exec(
        "INSERT INTO ops_parent VALUES (5, 'Zoë ✓', 0.1), (9, 'b', NULL), (40, 'gone', 1e300)",
      );
      db.exec('DELETE FROM ops_parent WHERE id = 40');
      db.exec("INSERT INTO ops_loose VALUES ('x'), ('x'), ('')");
      const put = db.prepare('INSERT INTO ops_child (parent, k, body) VALUES (?, ?, ?)');
      for (let i = 0; i < rows; i++)
        put.run(i % 2 ? 5 : 9, `k${i}`, i % 50 ? `{"i":${i}}` : 'y'.repeat(20_000));
      db.exec('COMMIT');
      db.close();
      hash = await diskStorage(at('source')).folder('published').put('rules of a game');
      openJournal(at('source')).set({ kind: 'k', key: 'early', value: '1' });
      archive = (await save(at('source'))).bytes;
    }, ms);
    afterAll(async () => {
      await a?.close();
      await target?.drop();
      if (root) await rm(root, { recursive: true, force: true });
    }, ms);

    it(
      'refuses an empty database and verifies a backup offline',
      async () => {
        await expect(openData(at('live'), r.placement, scopes)).rejects.toThrow(/no schema/);
        await expect(save(at('live'), r)).rejects.toThrow(/no schema/);
        const before = await migrateRemote(at('live'), r, false);
        expect(before.fresh).toBe(true);
        expect(before.pending).toHaveLength(scopes.length);
        await expect(migrateRemote(at('source'), r, true)).rejects.toThrow(/restore --yes/);
        await load(at('live'), archive, r, false);
        expect(await a.initialized()).toBe(false);
      },
      ms,
    );

    it(
      'restores into remote storage and backs it up unchanged',
      async () => {
        await load(at('live'), archive, r);
        expect((await readdir(at('live'))).sort()).toEqual([WORK_DIR, JOURNAL_FILE, MARKER].sort());
        const f = files();
        expect((await f.folder('published').get(hash))?.toString()).toBe('rules of a game');
        f.close();

        const back = await save(at('live'), r);
        expect(back.manifest.format).toBe(1);
        const first = await load(at('back'), archive);
        expect(back.manifest.migrations).toEqual(first.migrations);
        expect(Object.keys(back.manifest.files).sort()).toEqual(Object.keys(first.files).sort());
        await load(at('back'), back.bytes);
        expect(localSums(join(at('back'), DB_FILE), scopes)).toEqual(
          localSums(join(at('source'), DB_FILE), scopes),
        );
      },
      ms,
    );

    it(
      'continues numbering after the highest number handed out',
      async () => {
        if (target.db.open) return;
        const store = createStore(open(target.db, 'verify'));
        try {
          const row = await store.get<{ id: number }>(
            "INSERT INTO ops_parent (name) VALUES ('new') RETURNING id",
          );
          expect(row!.id).toBeGreaterThan(40);
          await store.run('DELETE FROM ops_parent WHERE id = ?', row!.id);
        } finally {
          await store.close();
        }
      },
      ms,
    );

    it(
      'keeps local and remote data apart and mirrors the journal',
      async () => {
        const local: Placement = { db: null, files: null };
        await expect(openData(at('live'), local, scopes)).rejects.toThrow(/remote storage/);
        await expect(save(at('live'))).rejects.toThrow(/remote storage/);
        await expect(migrateRemote(at('live'), null, true)).rejects.toThrow(/remote storage/);
        await expect(openData(at('live'), { db: target.db, files: null }, scopes)).rejects.toThrow(
          /ZOLVERY_STORAGE=s3/,
        );

        const d = await openData(at('live'), r.placement, scopes);
        await openJournal(at('live')).record({ kind: 'k', key: 'late', value: '2' });
        await d.close();

        // A replacement host with an empty volume.
        await mkdir(at('other'));
        const e = await openData(at('other'), r.placement, scopes);
        expect(e.journal.keys('k').sort()).toEqual(['early', 'late']);
        await e.close();
        expect(existsSync(join(at('other'), MARKER))).toBe(true);
      },
      ms,
    );

    it(
      'blocks startup after an interrupted restore and finishes on a rerun',
      async () => {
        const f = files();
        const extra = await f.folder('published').put('added later');
        await a.query("INSERT INTO ops_loose (v) VALUES ('later')", [], false);
        const cut: Remote = {
          ...r,
          placement: { ...r.placement, db: breaking(target.db, /^INSERT INTO ops_child/, 1) },
        };
        await expect(load(at('live'), archive, cut)).rejects.toThrow(/cut off/);
        expect(existsSync(join(at('live'), WORK_DIR, SWAPPING))).toBe(true);
        expect(await interrupted(a)).toBe(true);
        await expect(openData(at('live'), r.placement, scopes)).rejects.toThrow(/interrupted/);
        await expect(save(at('live'), r)).rejects.toThrow(/interrupted/);
        // The mark in the database alone is enough.
        await expect(openData(at('other'), r.placement, scopes)).rejects.toThrow(/interrupted/);
        await expect(save(at('other'), r)).rejects.toThrow(/interrupted/);
        await expect(migrateRemote(at('other'), r, true)).rejects.toThrow(/interrupted/);

        await rm(join(at('live'), JOURNAL_FILE));
        await load(at('live'), archive, r);
        expect(await interrupted(a)).toBe(false);
        expect(await count('ops_child')).toBe(rows);
        expect(await count('ops_loose')).toBe(3);
        expect(await f.folder('published').get(extra)).toBeNull();
        f.close();
        const d = await openData(at('live'), r.placement, scopes);
        expect(d.journal.keys('k').sort()).toEqual(['early', 'late']);
        await d.close();
      },
      ms,
    );

    it(
      'refuses oversized data before changing anything',
      async () => {
        await load(at('big'), archive);
        exec(
          join(at('big'), DB_FILE),
          'UPDATE ops_parent SET name = ? WHERE id = 9',
          'z'.repeat(BUDGET.db.keyBytes + 1),
        );
        const big = (await save(at('big'))).bytes;
        await expect(load(at('live'), big, r)).rejects.toThrow(/ops_parent row 2: key \(name\)/);
        expect(existsSync(join(at('live'), WORK_DIR, SWAPPING))).toBe(false);
        expect(await count('ops_child')).toBe(rows);
      },
      ms,
    );

    it(
      'fails loudly when reading out takes too long',
      async () => {
        await expect(copyOut(a, at('slow.db'), scopes, { ms: -1 })).rejects.toThrow(/longer than/);
        expect(existsSync(at('slow.db'))).toBe(false);
      },
      ms,
    );

    it(
      'migrates through the command and never exits 2',
      async () => {
        const next = [...scopes.slice(0, -1), LATER];
        const said: string[] = [];
        const run = (args: string[], s = next) =>
          command(args, {
            remote: true,
            scopes: () => s,
            env: { DATA_DIR: at('live') },
            placement: () => r.placement,
            say: (m) => said.push(m),
          });
        await expect(openData(at('live'), r.placement, next)).rejects.toThrow(/behind/);
        // A newer build still backs up an older database.
        expect((await save(at('live'), { ...r, scopes: next })).manifest.migrations.ops_extra).toBe(
          1,
        );

        expect(await run(['migrate', '--now'])).toBe(1);
        expect(await run(['migrate', 'file'])).toBe(1);
        expect(await run(['migrate'])).toBe(0);
        expect(said.join('\n')).toMatch(/Pending ops_extra: steps 2 to 2/);
        expect(await run(['migrate', '--yes'])).toBe(0);
        expect(await run(['migrate', '--yes'])).toBe(0);
        expect(said.at(-1)).toMatch(/up to date/);
        expect(await run(['migrate', '--yes'], scopes)).toBe(1);
        expect(said.at(-1)).toMatch(/newer/);
        await expect(openData(at('live'), r.placement, scopes)).rejects.toThrow(/newer/);
        await expect(load(at('live'), archive, r)).rejects.toThrow(/newer/);

        // An older backup is brought up to date on the way in.
        await writeFile(at('a.tgz'), archive);
        expect(await run(['restore', at('a.tgz'), '--yes'])).toBe(0);
        expect(await run(['create', at('b.tgz')])).toBe(0);
        await restoreBackup(at('back'), createReadStream(at('b.tgz')), true);
        expect(localSums(join(at('back'), DB_FILE), next).ops_child.rows).toBe(rows);
      },
      ms,
    );

    it(
      'returns to local storage through a local restore',
      async () => {
        await load(at('live'), archive);
        expect(existsSync(join(at('live'), MARKER))).toBe(false);
        const d = await openData(at('live'), { db: null, files: null }, scopes);
        expect(d.journal.get('k', 'late')).toBe('2');
        await d.close();
        expect(await diskStorage(at('live')).folder('published').get(hash)).not.toBeNull();
      },
      ms,
    );

    it(
      'sets up a new installation on an empty volume',
      async () => {
        const next = [...scopes.slice(0, -1), LATER];
        const done = await migrateRemote(at('fresh'), { ...r, scopes: next }, true);
        expect(done).toEqual({ pending: [], fresh: true });
        expect(existsSync(join(at('fresh'), MARKER))).toBe(true);
        const m = s3Mirror(target.files);
        expect((await m.read())?.toString()).toContain('late');
        m.close();
      },
      ms,
    );
  });
}

/** Copies an archive made before remote storage existed. */
export async function legacyRoundTrip(root: string, db: RemoteDb) {
  const r: Remote = { placement: { db, files: null }, scopes: [LEGACY] };
  const dir = join(root, 'legacy');
  await restoreBackup(dir, createReadStream(FIXTURE), true, r);
  const back = await save(dir, r);
  await load(join(root, 'legacy-back'), back.bytes);
  const file = join(root, 'legacy-back', DB_FILE);
  expect(localSums(file, [LEGACY]).legacy.rows).toBe(1);
  const a = (db.open ?? postgresAdapter)(db);
  try {
    expect((await copyInto(file, a, [LEGACY])).legacy.rows).toBe(1);
  } finally {
    await a.close();
  }
}

/** Rolls back a deploy whose migration ran before the new release failed. */
export async function rebuildRoundTrip(root: string, db: RemoteDb) {
  const at = (n: string) => join(root, n);
  const old: Scope = {
    scope: 'rb',
    steps: [
      `CREATE TABLE rb_parent (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL);
       CREATE TABLE rb_child (parent INTEGER NOT NULL REFERENCES rb_parent (id), k TEXT NOT NULL, PRIMARY KEY (parent, k));`,
    ],
  };
  const next: Scope[] = [
    {
      scope: 'rb',
      steps: [
        ...old.steps,
        'ALTER TABLE rb_child ADD COLUMN n INTEGER NOT NULL DEFAULT 4; CREATE INDEX rb_name ON rb_parent (name)',
      ],
    },
    {
      scope: 'rb_new',
      steps: [
        'CREATE TABLE rb_new (id TEXT PRIMARY KEY, parent INTEGER REFERENCES rb_parent (id))',
      ],
    },
  ];
  const file = join(at('rb-src'), DB_FILE);
  build(file, [old]);
  exec(file, "INSERT INTO rb_parent VALUES (7, 'before')");
  exec(file, "INSERT INTO rb_child VALUES (7, 'k')");
  const want = localSums(file, [old]);
  const { bytes } = await save(at('rb-src'));
  await writeFile(at('rb.tgz'), bytes);

  const placement: Placement = { db, files: null };
  const r: Remote = { placement, scopes: [old] };
  const said: string[] = [];
  const run = (args: string[], d = db) =>
    command(args, {
      remote: true,
      scopes: () => [old],
      env: { DATA_DIR: at('rb-live') },
      placement: () => ({ db: d, files: null }),
      say: (m) => said.push(m),
    });
  const restore = ['restore', at('rb.tgz'), '--yes'];
  const rebuild = [...restore, '--rebuild-schema'];
  const a = (db.open ?? postgresAdapter)(db);
  const rows = async (sql: string) => (await a.query(sql, [], true)).rows;
  const restored = async () => {
    const back = await save(at('rb-live'), r);
    expect(back.manifest.migrations).toEqual({ rb: 1 });
    await load(at('rb-back'), back.bytes);
    expect(localSums(join(at('rb-back'), DB_FILE), [old])).toEqual(want);
    expect(await rows('SELECT scope, applied FROM migrations')).toEqual([
      { scope: 'rb', applied: 1 },
    ]);
    expect(await rows('SELECT * FROM rb_child')).toEqual([{ parent: 7, k: 'k' }]);
    await (await openData(at('rb-live'), placement, [old])).close();
  };
  try {
    // Where the schema isn't newer, the flag drops nothing.
    expect(await run(rebuild)).toBe(0);
    expect(await run(rebuild, breaking(db, /^DROP/, 0))).toBe(0);

    await migrateRemote(at('rb-live'), { ...r, scopes: next }, true);
    await a.query("INSERT INTO rb_new (id, parent) VALUES ('after', 7)", [], false);
    const newer = (await save(at('rb-live'), { ...r, scopes: next })).bytes;
    await writeFile(at('rb-newer.tgz'), newer);

    expect(await run(restore)).toBe(1);
    expect(said.at(-1)).toMatch(/newer.*--rebuild-schema/);
    expect(await run(['restore', at('rb.tgz'), '--rebuild-schema'])).toBe(0);
    // A backup this build can't take drops nothing.
    expect(await run(['restore', at('rb-newer.tgz'), '--yes', '--rebuild-schema'])).toBe(1);
    expect(await rows('SELECT id FROM rb_new')).toEqual([{ id: 'after' }]);
    expect(existsSync(join(at('rb-live'), WORK_DIR, SWAPPING))).toBe(false);

    // Cut off between dropping the tables and forgetting their steps.
    expect(await run(rebuild, breaking(db, /^UPDATE migrations/, 0))).toBe(1);
    expect(said.at(-1)).toMatch(/cut off/);
    expect(await interrupted(a)).toBe(true);
    await expect(openData(at('rb-other'), placement, next)).rejects.toThrow(/interrupted/);
    await expect(migrateRemote(at('rb-other'), { ...r, scopes: next }, true)).rejects.toThrow(
      /interrupted/,
    );
    expect(await run(rebuild)).toBe(0);
    await restored();

    // A first build of a new scope that the newer release left unfinished.
    await a.query(
      "INSERT INTO migrations (scope, applied, target, done) VALUES ('rb_new', 0, 1, 0)",
      [],
      false,
    );
    await a.query('CREATE TABLE rb_new (id TEXT PRIMARY KEY)', [], false);
    expect(await run(restore)).toBe(1);
    expect(said.at(-1)).toMatch(/rb_new.*--rebuild-schema/);
    expect(await run(rebuild)).toBe(0);
    await restored();
  } finally {
    await a.close();
  }
}
