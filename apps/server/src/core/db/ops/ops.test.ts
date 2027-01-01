import { createReadStream, existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { migrateRemote, restoreBackup } from '../../../../../../deploy/backup';
import { command } from '../../../../../../deploy/command';
import { BUDGET } from '../../config';
import { JOURNAL_FILE, type Mirror, openJournal, syncJournal } from '../../journal';
import { diskStorage } from '../../storage';
import { fakeS3 } from '../../storage/testing';
import { DB_FILE, SWAPPING, WORK_DIR } from '../../store';
import { copyInto, copyOut, localSums, stageSqlite } from '../copy';
import { MARKER, openData, placementOf } from '../remote';
import { deriveSchema } from '../schema';
import { featureScopes, remote } from '../testing';
import {
  EXTRA,
  exec,
  FIXTURE,
  LEGACY,
  legacyRoundTrip,
  load,
  opsSuite,
  rebuildRoundTrip,
  save,
} from './suite';
import { build, populate, standIn } from './testing';

// The remote run covers the same ground on a real database.
describe.skipIf(remote())('offline', () => {
  let root: string;
  const at = (n: string) => join(root, n);
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'copy-'));
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  opsSuite(
    'a stand-in',
    async () => {
      const dir = await mkdtemp(join(tmpdir(), 'stand-in-'));
      const s = standIn(join(dir, 'remote.db'));
      const s3 = await fakeS3(2);
      return {
        db: s.db,
        files: s3.config,
        drop: async () => {
          s.close();
          await s3.close();
          await rm(dir, { recursive: true, force: true });
        },
      };
    },
    featureScopes,
  );

  it('fills nearly every table with sample rows', async () => {
    const scopes = await featureScopes();
    build(at('a.db'), scopes);
    expect(populate(at('a.db'), scopes)).toBeGreaterThan(deriveSchema(scopes).size * 0.8);
  });

  it('clears and copies more than one transaction holds', async () => {
    const s = standIn(at('r.db'));
    const a = s.db.open!(s.db);
    const file = at('a.db');
    build(file, [EXTRA]);
    const db = new DatabaseSync(file);
    db.exec(
      "BEGIN; INSERT INTO ops_parent VALUES (3, 'a', 2.5), (8, 'b', 1); DELETE FROM ops_parent WHERE id = 8",
    );
    const put = db.prepare('INSERT INTO ops_child VALUES (3, ?, ?)');
    const loose = db.prepare('INSERT INTO ops_loose VALUES (?)');
    for (let i = 0; i < BUDGET.db.txRows + 100; i++) {
      put.run(`k${i}`, 'v');
      loose.run(`v${i}`);
    }
    for (let i = 0; i < 12; i++) put.run(`big${i}`, 'b'.repeat(900_000));
    db.exec('COMMIT');
    db.close();
    try {
      const want = localSums(file, [EXTRA]);
      expect(await copyInto(file, a, [EXTRA])).toEqual(want);
      expect(s.restarts.get('ops_parent')).toBe(9);
      expect(await copyInto(file, a, [EXTRA])).toEqual(want);
      expect(await copyOut(a, at('b.db'), [EXTRA])).toEqual(want);
      expect(localSums(at('b.db'), [EXTRA])).toEqual(want);
    } finally {
      await a.close();
      s.close();
    }
  });

  it('lists what the remote database would refuse', () => {
    const file = at('a.db');
    build(file, [EXTRA]);
    exec(file, "INSERT INTO ops_parent VALUES (1, 'a', 'text')");
    exec(file, "INSERT INTO ops_child VALUES (1, 'k', ?)", 'v'.repeat(BUDGET.db.valueBytes + 1));
    exec(file, "INSERT INTO ops_child VALUES (1, 'l', ?)", 'a\0b');
    exec(file, "INSERT INTO ops_child VALUES (2, 'm', '')");
    let said = '';
    try {
      stageSqlite(file, [EXTRA]);
    } catch (e) {
      said = (e as Error).message;
    }
    expect(said).toMatch(/score isn't a number/);
    expect(said).toMatch(/body holds \d+ bytes/);
    expect(said).toMatch(/NUL/);
    expect(said).toMatch(/missing row of ops_parent/);
    expect(() => stageSqlite(file, [LEGACY])).toThrow(/ops_extra/);
  });

  it('restores an archive from before remote storage', async () => {
    await restoreBackup(at('old'), createReadStream(FIXTURE), true);
    expect(localSums(join(at('old'), DB_FILE), [LEGACY]).legacy.rows).toBe(1);
    expect(openJournal(at('old')).get('legacy', 'one')).toBe('kept');
    const s = standIn(at('r.db'));
    await legacyRoundTrip(root, s.db);
    s.close();
  });

  it('rebuilds a newer schema only when asked', async () => {
    const s = standIn(at('r.db'));
    await rebuildRoundTrip(root, s.db);
    s.close();
  });

  it('resumes a schema build cut short and reuses one built ahead', async () => {
    const s = standIn(at('r.db'));
    const scopes = [LEGACY, EXTRA];
    build(join(at('src'), DB_FILE), scopes);
    populate(join(at('src'), DB_FILE), scopes);
    const want = localSums(join(at('src'), DB_FILE), scopes);
    const { bytes } = await save(at('src'));
    const cut = {
      ...s.db,
      open(o: typeof s.db) {
        const a = s.db.open!(o);
        return {
          ...a,
          migrate: async (scope: string, steps: (typeof scopes)[0]['steps']) => {
            if (scope === EXTRA.scope) throw new Error('build cut off');
            await a.migrate(scope, steps);
          },
        };
      },
    };
    await expect(
      load(at('src'), bytes, { placement: { db: cut, files: null }, scopes }),
    ).rejects.toThrow(/cut off/);
    expect(existsSync(join(at('src'), WORK_DIR, SWAPPING))).toBe(false);

    const said: string[] = [];
    const r = { placement: { db: s.db, files: null }, scopes, say: (m: string) => said.push(m) };
    await migrateRemote(at('scratch'), r, true);
    expect(said).toEqual([`Migrating ${EXTRA.scope}...`]);
    said.length = 0;
    await load(at('src'), bytes, r);
    expect(said).toEqual([]);
    await load(at('back'), (await save(at('src'), r)).bytes);
    expect(localSums(join(at('back'), DB_FILE), scopes)).toEqual(want);
    s.close();
  });

  it('handles files in S3 beside a local database', async () => {
    const s3 = await fakeS3();
    try {
      const r = { placement: placementOf(s3.env), scopes: [LEGACY] };
      await expect(openData(at('d'), r.placement, [LEGACY])).rejects.toThrow(/migrate --yes/);
      build(join(at('src'), DB_FILE), [LEGACY]);
      exec(join(at('src'), DB_FILE), "INSERT INTO legacy VALUES (1, 'a')");
      const h = await diskStorage(join(at('src')))
        .folder('pictures')
        .put('pic');
      await writeFile(join(at('src'), 'note.txt'), 'kept');
      const { bytes } = await save(at('src'));
      await expect(migrateRemote(at('src'), r, true)).rejects.toThrow(/restore --yes/);

      await load(at('d'), bytes, r);
      expect(existsSync(join(at('d'), 'pictures'))).toBe(false);
      expect(existsSync(join(at('d'), 'note.txt'))).toBe(true);
      const d = await openData(at('d'), r.placement, [LEGACY]);
      await d.journal.record({ kind: 'k', key: 'a', value: '1' });
      await d.close();
      const back = await save(at('d'), r);
      expect(Object.keys(back.manifest.files).sort()).toEqual(
        [DB_FILE, JOURNAL_FILE, 'note.txt', `pictures/${h.slice(0, 2)}/${h}`].sort(),
      );
      await expect(save(at('d'))).rejects.toThrow(/ZOLVERY_STORAGE=s3/);

      await migrateRemote(at('new'), r, true);
      expect(existsSync(join(at('new'), MARKER))).toBe(true);
    } finally {
      await s3.close();
    }
  });

  it('mirrors journal writes in order and keeps nothing a failed write held', async () => {
    let held: Buffer | null = null;
    let down = false;
    const mirror: Mirror = {
      read: async () => held,
      write: async (d) => {
        await new Promise((r) => setTimeout(r, 2));
        if (down) throw new Error('down');
        held = d;
      },
    };
    const j = openJournal(at('j'), mirror);
    expect(() => j.set({ kind: 'k', key: 'a', value: '1' })).toThrow(/record/);
    await Promise.all(['a', 'b', 'c'].map((key) => j.record({ kind: 'k', key, value: 'v' })));
    down = true;
    await expect(j.record({ kind: 'k', key: 'd', value: 'v' })).rejects.toThrow('down');
    expect(j.get('k', 'd')).toBeNull();
    down = false;
    await j.record({ kind: 'k', key: 'a', value: null });

    openJournal(at('j2')).set({ kind: 'k', key: 'e', value: 'v' });
    await syncJournal(at('j2'), mirror);
    expect(openJournal(at('j2')).keys('k').sort()).toEqual(['b', 'c', 'e']);
    await syncJournal(at('j'), mirror);
    expect(openJournal(at('j')).get('k', 'e')).toBe('v');

    const plain = openJournal(at('j3'));
    await plain.record({ kind: 'k', key: 'a', value: '1' });
    expect(plain.get('k', 'a')).toBe('1');
  });

  it('answers migrate in local mode and with bad settings', async () => {
    const said: string[] = [];
    const run = (args: string[], on: boolean, env: NodeJS.ProcessEnv = {}) =>
      command(args, {
        remote: on,
        scopes: () => [LEGACY],
        env: { DATA_DIR: at('c'), ...env },
        say: (m) => said.push(m),
      });
    expect(await run(['migrate', '--yes'], true)).toBe(0);
    expect(said.at(-1)).toMatch(/Nothing to migrate/);
    expect(await run(['migrate'], true, { ZOLVERY_DB: 'dsql' })).toBe(1);
    expect(await run(['nonsense'], true)).toBe(2);
    // Hosts may pass the flag on every rollback, including one into local storage.
    const back = ['restore', FIXTURE, '--yes', '--rebuild-schema'];
    expect(await run(back, false)).toBe(2);
    expect(await run(['create', '--rebuild-schema'], true)).toBe(2);
    expect(await run(['migrate', '--rebuild-schema'], true)).toBe(1);
    expect(await run(back, true)).toBe(0);
  });
});
