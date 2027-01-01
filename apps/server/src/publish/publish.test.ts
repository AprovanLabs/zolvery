import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSandbox, type Executor } from '@aprovan/rules-sandbox';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildKit, compileGame, compileTest, packGame, readGame } from 'zolvery/compile';
import { templateFor } from 'zolvery/maker';
import { type Actor, GUEST, isTestFile } from 'zolvery/platform';
import { platformDay } from 'zolvery/runtime';
import { MIGRATIONS as AUTH } from '../auth/players';
import { auth, cookieFrom, signIn, visit } from '../auth/testing';
import boards from '../boards';
import { BUDGET } from '../core/config';
import * as sequential from '../core/seq';
import { diskStorage } from '../core/storage';
import { all } from '../core/storage/testing';
import { openStore, StoreError } from '../core/store';
import { testServer } from '../core/testing';
import matches from '../matches';
import { MATCHES } from '../matches/service';
import { openPreviews } from './catalog';
import { compilerMemory, createCompiler, createGate } from './compiler';
import { MIGRATIONS } from './db';
import publish, { slugify } from './index';
import { LISTINGS, PUBLISHING, type Published } from './service';

let kit: string;
let box: Executor;
beforeAll(async () => {
  kit = JSON.stringify(
    await buildKit(fileURLToPath(new URL('../../../../packages/kit/src', import.meta.url))),
  );
  box = await createSandbox();
});

let ada: Actor;
let bob: Actor;
let mod: Actor;
let adaCookie: string;
let identify: typeof s.app.identify;

let s: Awaited<ReturnType<typeof testServer>>;
let open = false;
let who: Actor;
afterEach(async () => {
  if (open) await s.close();
  open = false;
});

async function start(dataDir?: string) {
  s = await testServer([auth, boards, matches, publish], { executor: box, dataDir });
  open = true;
  ({ actor: ada, cookie: adaCookie } = await signIn(s, 'ada', { name: 'Ada', maker: true }));
  bob = (await signIn(s, 'bob', { name: 'Bob', maker: true })).actor;
  mod = (await signIn(s, 'mod', { name: 'Mod', maker: true, moderator: true })).actor;
  identify = s.app.identify;
  who = ada;
  s.app.identify = () => who;
  await writeFile(join(s.app.config.distDir, 'kit.json'), kit);
}

async function deleteAda() {
  s.app.identify = identify;
  const res = await fetch(`${s.url}/api/account/delete`, {
    method: 'POST',
    headers: { cookie: adaCookie, 'content-type': 'application/json' },
    body: '{}',
  });
  const { to } = await res.json();
  await visit(s, to, `${adaCookie}; ${cookieFrom(res, 'flow')}`);
}

const blank = templateFor('blank')!.files['game.tsx'] as string;
const files = (name = 'Tapper') => ({ 'game.tsx': blank.replace('Untitled game', name) });
const make = async (f: object = files()) => (await s.call('/api/maker/games', { files: f })).body;
const at = (d: { id: string }, rest = '') => `/api/maker/games/${d.id}${rest}`;

describe('drafts', () => {
  it('are private to their maker and guarded by seq', async () => {
    await start();
    const d = (await s.call('/api/maker/games', { template: 'dice' })).body;
    expect(d).toMatchObject({ name: 'Pig', seq: 1, live: null, changed: true });
    const saved = await s.call(at(d), { seq: 1, files: files() });
    expect(saved.body.seq).toBe(2);
    expect((await s.call(at(d), { seq: 1, files: files() })).status).toBe(409);
    expect((await s.call(at(d), { seq: 2, files: { '../x.ts': '' } })).status).toBe(400);
    expect((await s.call('/api/maker/games')).body).toMatchObject([{ name: 'Tapper' }]);

    for (const other of [bob, mod]) {
      who = other;
      expect((await s.call(at(d))).status).toBe(404);
      expect((await s.call(at(d), { seq: 2, files: files() })).status).toBe(404);
      expect((await s.call(at(d, '/publish'), { seq: 2 })).status).toBe(404);
    }
    who = { ...ada, maker: false };
    expect((await s.call('/api/maker/games')).status).toBe(403);
    who = GUEST;
    expect((await s.call('/api/maker/games')).status).toBe(401);
    who = ada;
    expect((await s.call(at(d, '/delete'), {})).status).toBe(200);
    expect((await s.call('/api/maker/games')).body).toEqual([]);
  });

  it('stay private for subscribers and moderators without an invitation', async () => {
    await start();
    const service = s.app.services.get(PUBLISHING);
    who = { ...ada, maker: false, plan: 'pro' };
    expect((await s.call('/api/maker/games')).status).toBe(403);
    who = { ...ada, maker: false, plan: 'max' };
    const d = await make();
    expect((await s.call(at(d), { seq: 1, files: files('Mine') })).body.seq).toBe(2);
    expect((await s.call(at(d, '/publish'), { seq: 2 })).status).toBe(403);

    expect(await service.save(d.id, 1, files('Stale'))).toBeNull();
    expect(await service.save(d.id, 2, files('Saved'))).toBe(3);
    expect(await service.preview(d.id, files('Tried'))).toMatchObject({
      ok: true,
      manifest: { name: 'Tried' },
    });
    expect((await service.draft(d.id))!.name).toBe('Saved');

    const more = await sequential.from({ length: BUDGET.compile.drafts - 1 }, async () =>
      service.create(who, files()),
    );
    await expect(service.create(who, files())).rejects.toThrow(/at most/);
    await service.remove(more[0].id);
    expect(await service.draft(more[0].id)).toBeNull();
    expect((await s.call(at(d, '/delete'), {})).status).toBe(200);

    who = { ...ada, maker: false, moderator: true };
    expect((await s.call('/api/maker/games')).status).toBe(200);
    who = { ...ada, maker: false, plan: 'max' };
    const codes: number[] = [];
    for (let i = 0; i <= BUDGET.compile.draftBuilds; i++) {
      const r = await s.call('/api/maker/games', { files: files() });
      codes.push(r.status);
      if (r.body.id) await service.remove(r.body.id);
    }
    expect(codes).toContain(429);
  });

  it('show their own icon to their maker', async () => {
    await start();
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>';
    const d = await make({ ...files(), 'icon.svg': svg });
    const listed = async () => (await s.call('/api/maker/games')).body[0].icon;
    expect(d.icon).toBe(at(d, '/icon?v=1'));
    expect(await listed()).toBe(d.icon);
    const res = await fetch(s.url + d.icon);
    expect(await res.text()).toBe(svg);
    expect(res.headers.get('content-type')).toBe('image/svg+xml');
    expect(res.headers.get('content-security-policy')).toContain('sandbox');
    expect(res.headers.get('cache-control')).toContain('private');
    who = bob;
    expect((await fetch(s.url + d.icon)).status).toBe(404);
    who = ada;

    // Drafts from before icons were tracked get theirs.
    const old = openStore(':memory:');
    await old.migrate('auth', AUTH);
    await old.migrate('publish', MIGRATIONS.slice(0, 4));
    await old.run(
      `INSERT INTO players (id, subject, email, name, name_key, created) VALUES ('p', 'p', '', 'p', 'p', 0)`,
    );
    for (const [id, f] of [
      ['a', { ...files(), 'icon.png': { base64: 'AAAA' } }],
      ['b', { ...files(), 'art/icon.svg': svg }],
    ] as const)
      await old.run(
        `INSERT INTO maker_games (id, owner, name, files, digest, created, updated)
         VALUES (?, 'p', 'n', ?, 'd', 0, 0)`,
        id,
        JSON.stringify(f),
      );
    await old.migrate('publish', MIGRATIONS);
    expect(await old.all('SELECT id, draft_icon FROM maker_games ORDER BY id')).toEqual([
      { id: 'a', draft_icon: 1 },
      { id: 'b', draft_icon: 0 },
    ]);
    await old.close();

    const one = (await s.call(at(d, '/publish'), { seq: 1 })).body;
    expect(await listed()).toBe(`/g/${one.version.version}/icon`);
    await s.call(at(d), { seq: 1, files: { ...files(), 'icon.png': { base64: 'AAAA' } } });
    const next = await fetch(s.url + (await listed()));
    expect(next.headers.get('content-type')).toBe('image/png');
    expect((await next.arrayBuffer()).byteLength).toBe(3);
    await s.call(at(d), { seq: 2, files: files() });
    expect(await listed()).toBeNull();
    expect((await fetch(s.url + at(d, '/icon'))).status).toBe(404);
  });

  it('preview without publishing', async () => {
    await start();
    const d = await make();
    const p = (await s.call(at(d, '/preview'), {})).body;
    expect(p).toMatchObject({ ok: true, manifest: { name: 'Tapper' } });
    const frame = await fetch(s.url + p.frame);
    expect(frame.headers.get('content-security-policy')).toContain('sandbox');
    expect(frame.headers.get('cache-control')).toContain('private');
    expect((await s.call('/api/games')).body).toEqual([]);

    await s.call(at(d), { seq: 1, files: { 'game.tsx': 'const = 1' } });
    const bad = (await s.call(at(d, '/preview'), {})).body;
    expect(bad).toMatchObject({ ok: false, problems: [{ file: 'game.tsx', line: 1 }] });
  });
});

describe('publishing', () => {
  it('creates immutable versions in the catalog', async () => {
    await start();
    const events: Published[] = [];
    const service = s.app.services.get(PUBLISHING);
    service.onPublish(async (e) => {
      s.app.store.afterCommit(() => void events.push(e));
    });

    const d = await make({ ...files(), 'rules.md': 'Tap.', 'icon.svg': '<svg/>' });
    expect((await s.call(at(d, '/check'), {})).body.ok).toBe(true);
    const one = (await s.call(at(d, '/publish'), { seq: 1, note: 'First' })).body;
    expect(one).toMatchObject({ ok: true, slug: 'tapper', version: { number: 1, note: 'First' } });
    expect((await s.call(at(d, '/publish'), { seq: 1 })).status).toBe(409);

    who = GUEST;
    const game = (await s.call('/api/games/tapper')).body;
    expect(game).toMatchObject({ author: 'Ada', ownerId: ada.id, guide: 'Tap.' });
    for (const url of [game.frame, game.rules, game.icon])
      expect((await fetch(s.url + url)).status).toBe(200);

    who = ada;
    await s.call(at(d), { seq: 1, files: files('Tapper 2') });
    const two = (await s.call(at(d, '/publish'), { seq: 2, reset: true })).body;
    expect(two.slug).toBe('tapper');
    expect(two.version.reset).toBe(true);
    expect(events[1]).toMatchObject({ reset: true, previous: { version: one.version.version } });
    // The first version still serves.
    expect((await fetch(`${s.url}/g/${one.version.version}/rules.js`)).status).toBe(200);

    const list = (await s.call(at(d, '/versions'))).body;
    expect(list.map((v: any) => [v.number, v.current])).toEqual([
      [2, true],
      [1, false],
    ]);
    expect((await s.call(at(d, '/versions/1'))).body.files['rules.md']).toBe('Tap.');
    expect((await s.call(at(d, '/versions/1.5'))).status).toBe(404);
    await s.call(at(d, '/versions/1/live'), {});
    expect((await s.call('/api/games/tapper')).body.manifest.name).toBe('Tapper');
    expect((await s.call(at(d))).body.changed).toBe(true);

    // The same code from another maker is a separate game.
    who = bob;
    const copy = await make({ ...files(), 'rules.md': 'Tap.', 'icon.svg': '<svg/>' });
    const other = (await s.call(at(copy, '/publish'), { seq: 1 })).body;
    expect(other.slug).toMatch(/^tapper-/);
    expect(other.version.version).not.toBe(one.version.version);
  });

  it('lets open matches finish and resets leaderboards on request', async () => {
    await start();
    const scored = (points: number, more = '') => ({
      'game.tsx': files()['game.tsx'].replace(
        'setup:',
        `${more} boards: { best: { title: 'Best', score: () => ${points} } }, setup:`,
      ),
    });
    const d = await make(scored(10));
    let seq = 1;
    const release = async (f: object, reset = false) => {
      await s.call(at(d), { seq, files: f });
      const r = (await s.call(at(d, '/publish'), { seq: ++seq, reset })).body;
      expect(r.ok).toBe(true);
      return r.version;
    };
    const begin = async (actor: Actor, o = {}) => {
      who = actor;
      return (await s.call('/api/matches', { game: 'tapper', ...o })).body;
    };
    const finish = async (actor: Actor, m: { id: string }) => {
      who = actor;
      let out: any;
      for (let i = 0; i < 3; i++)
        out = (await s.call(`/api/matches/${m.id}/moves`, { move: ['tap'], seq: i })).body;
      who = ada;
      expect(out.match.status).toBe('finished');
      return out.match;
    };
    const board = async () =>
      (await s.call('/api/games/tapper/boards/best')).body.rows.map((r: any) => [r.name, r.value]);

    const one = (await s.call(at(d, '/publish'), { seq, reset: true })).body.version;
    expect(one.reset).toBe(false);
    const early = await begin(bob);
    who = ada;
    await release(scored(20));

    // The open match resumes and scores on the old version.
    expect(await begin(bob)).toMatchObject({ id: early.id, version: one.version });
    expect((await fetch(s.url + early.frame)).status).toBe(200);
    await finish(bob, early);
    await finish(mod, await begin(mod));
    expect(await board()).toEqual([
      ['Mod', 20],
      ['Bob', 10],
    ]);

    // A reset clears the board and keeps matches in progress off it.
    const before = await begin(bob);
    const away = await begin(mod);
    who = ada;
    expect((await release(scored(5), true)).reset).toBe(true);
    expect(await board()).toEqual([]);
    expect((await finish(bob, before)).ranked).toBe(false);
    expect(await board()).toEqual([]);
    const after = await begin(mod);
    expect(after.id).not.toBe(away.id);
    await finish(mod, after);
    expect(await board()).toEqual([['Mod', 5]]);

    // A daily player gets the attempt back.
    const daily = "daily: { content: 'authored' },";
    await release(scored(5, daily));
    const service = s.app.services.get(MATCHES);
    await service.content.set((await s.app.catalog.get('tapper'))!, platformDay(), 'secret');
    const first = await begin(bob);
    expect(first.today.used).toBe(1);
    who = ada;
    await release(scored(6, daily), true);
    const second = await begin(bob);
    expect(second).toMatchObject({ ranked: true, daily: true, today: { used: 1 } });
    expect(second.id).not.toBe(first.id);

    // Deleting the game closes its matches and drops its content.
    who = ada;
    await s.call(at(d, '/delete'), {});
    expect((await service.get(second.id))?.status).toBe('closed');
    expect(await service.content.get('tapper', platformDay())).toBeNull();
  });

  it('starts a board over when its order changes', async () => {
    await start();
    const boards_ = (order?: string) => ({
      'game.tsx': files()['game.tsx'].replace(
        'setup:',
        `boards: { other: { title: 'Other', score: () => 1 }${
          order ? `, best: { title: 'Best', order: '${order}', score: () => 5 }` : ''
        } }, setup:`,
      ),
    });
    const d = await make(boards_('desc'));
    await s.call(at(d, '/publish'), { seq: 1 });
    let seq = 1;
    const release = async (order?: string) => {
      await s.call(at(d), { seq, files: boards_(order) });
      return (await s.call(at(d, '/publish'), { seq: ++seq })).body;
    };
    const play = async () => {
      const m = (await s.call('/api/matches', { game: 'tapper', fresh: true })).body;
      for (let i = 0; i < 3; i++)
        await s.call(`/api/matches/${m.id}/moves`, { move: ['tap'], seq: i });
    };
    const total = async (b: string) => (await s.call(`/api/games/tapper/boards/${b}`)).body.total;
    const flipped = [{ id: 'best', title: 'Best', why: 'its order' }];
    await play();
    expect(await total('best')).toBe(1);
    expect((await s.call(at(d))).body.boards.map((b: any) => b.id)).toEqual(['best', 'other']);

    // Dropping the board in between doesn't hide the change.
    expect((await release()).restarted).toBeUndefined();
    const r = await release('asc');
    expect(r.restarted).toEqual(flipped);
    expect(r.version.reset).toBe(false);
    expect(await total('best')).toBe(0);
    expect(await total('other')).toBe(1);

    await play();
    const list = (await s.call(at(d, '/versions'))).body;
    expect(list.find((v: any) => v.number === 1).restarts).toEqual(flipped);
    expect(list.find((v: any) => v.number === 3).restarts).toBeUndefined();
    const back = (await s.call(at(d, '/versions/1/live'), {})).body;
    expect(back.restarted).toEqual(flipped);
    expect(await total('best')).toBe(0);
  });

  it('accepts only registered rankings', async () => {
    await start();
    const f = {
      'game.tsx': files()['game.tsx'].replace(
        'setup:',
        "boards: { a: { title: 'A', score: () => 1, ranking: 'elo' } }, setup:",
      ),
    };
    const service = s.app.services.get(PUBLISHING);
    expect((await service.check(ada.id!, f)).ok).toBe(false);
    s.app.rankings.set('elo', s.app.rankings.get('points')!);
    expect((await service.check(ada.id!, f)).ok).toBe(true);
  });

  it('refuses games that fail checks', async () => {
    await start();
    const d = await make({
      ...files(),
      'game.test.ts': `import { it, expect } from 'vitest'; it('no', () => expect(1).toBe(2));`,
    });
    const r = (await s.call(at(d, '/publish'), { seq: 1 })).body;
    expect(r.ok).toBe(false);
    expect(r.report.tests[0].error).toMatch(/expected 1/);
    s.app.services.get(PUBLISHING).addCheck({
      id: 'never',
      title: 'Never',
      run: async () => {
        throw new Error('nope');
      },
    });
    const report = await s.app.services.get(PUBLISHING).check(ada.id!, files());
    expect(report.checks.at(-1)).toMatchObject({ id: 'never', status: 'fail' });
  });

  it('supports hiding and deleting', async () => {
    await start();
    const service = s.app.services.get(PUBLISHING);
    const d = await make();
    await s.call(at(d, '/publish'), { seq: 1 });
    expect((await s.call('/api/remix/tapper')).body.mine).toBe(d.id);
    expect(await service.setHidden('tapper', true)).toBe(true);
    await s.call(at(d), { seq: 1, files: files('Other') });
    expect((await s.call(at(d, '/publish'), { seq: 2 })).status).toBe(403);
    expect((await s.call(at(d, '/delete'), {})).status).toBe(403);
    who = bob;
    expect((await s.call('/api/games')).body).toEqual([]);
    expect((await s.call('/api/remix/tapper', {})).status).toBe(403);
    who = ada;
    await service.setHidden('tapper', false);
    expect((await s.call(at(d, '/delete'), {})).status).toBe(200);
    expect(await service.game('tapper')).toBeNull();
    expect((await s.call('/api/games/tapper')).status).toBe(404);
    // The slug stays retired.
    const again = await make();
    expect((await s.call(at(again, '/publish'), { seq: 1 })).body.slug).toMatch(/^tapper-/);
  });

  it('cleans up after a deleted account', async () => {
    await start();
    const d = await make();
    await s.call(at(d, '/publish'), { seq: 1 });
    await make(files('Draft'));
    const { source } = (await s.app.store.get<{ source: string }>(
      'SELECT source FROM maker_versions',
    ))!;
    const blobs = s.app.blobs('published');
    expect(await blobs.get(source)).not.toBeNull();
    who = bob;
    const r = (await s.call('/api/remix/tapper', {})).body;
    await s.call(at(r), { seq: 1, files: files('Copy') });
    await s.call(at(r, '/publish'), { seq: 2 });

    await deleteAda();

    const left = await s.app.store.all('SELECT id FROM maker_games');
    expect(left).toEqual([{ id: r.id }]);
    expect(await s.app.store.all('SELECT 1 FROM maker_versions')).toHaveLength(1);
    expect((await s.call('/api/games/copy')).body.parent).toMatchObject({
      name: 'a removed game',
      author: 'a former maker',
    });
    await vi.waitFor(async () => expect(await blobs.get(source)).toBeNull());
    expect((await fetch(`${s.url}${(await s.call('/api/games/copy')).body.rules}`)).status).toBe(
      200,
    );
  });
});

describe('leftovers', () => {
  const shown = async (url: string) => (await fetch(s.url + url)).status;
  const preview = async (d: { id: string }) => (await s.call(at(d, '/preview'), {})).body.frame;

  it('of previews go with the game and the account', async () => {
    await start();
    const stored = diskStorage(s.app.config.dataDir);
    const left = async () => (await all(stored.list())).filter((b) => b.folder === 'previews');
    const [one, twin, other] = [await make(), await make(), await make(files('Other'))];
    const shared = await preview(one);
    expect(await preview(twin)).toBe(shared);
    const alone = await preview(other);

    await s.call(at(one, '/delete'), {});
    expect(await shown(shared)).toBe(200);
    await s.call(at(twin, '/delete'), {});
    expect(await shown(shared)).toBe(404);
    expect(await left()).toHaveLength(1);

    await deleteAda();
    expect(await shown(alone)).toBe(404);
    await vi.waitFor(async () => expect(await left()).toEqual([]));
  });

  it('of previews expire', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'previews-'));
    const stored = diskStorage(dir);
    const left = async () => (await all(stored.list())).length;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const p = await openPreviews(stored.folder('previews'), 5, 1000);
    try {
      await p.put('a', 'A', {});
      vi.advanceTimersByTime(600);
      await p.put('b', 'B', {});
      vi.advanceTimersByTime(500);
      expect(await left()).toBe(1);
      expect(await p.get('a')).toBeNull();
      vi.advanceTimersByTime(600);
      expect(await left()).toBe(0);
      expect(await p.get('b')).toBeNull();

      // A claim dropped while its frame is being stored leaves nothing behind.
      const late = p.put('c', 'C', {}, { game: 'g', owner: 'o' });
      await p.drop((c) => c.game === 'g');
      await late;
      expect(await p.get('c')).toBeNull();
      expect(await left()).toBe(0);
    } finally {
      await p.close();
      vi.useRealTimers();
      await rm(dir, { recursive: true });
    }
  });

  it('of an interrupted deletion are removed at the next start', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'restart-'));
    try {
      await start(dir);
      const gone = await make();
      const kept = await make({ ...files('Kept'), 'icon.svg': '<svg/>' });
      await s.call(at(gone, '/publish'), { seq: 1 });
      await s.call(at(kept, '/publish'), { seq: 1 });
      const blobs = diskStorage(dir).folder('published');
      const row = async (id: string) =>
        (await s.app.store.get<Record<string, string>>(
          'SELECT source, rules, frame, icon FROM maker_versions WHERE game = ?',
          id,
        ))!;
      const lost = (await row(gone.id)).source;
      const live = Object.values(await row(kept.id));
      // As if the server stopped between dropping the rows and removing the files.
      await s.app.store.run('DELETE FROM maker_games WHERE id = ?', gone.id);
      const part = join(dir, 'published', lost.slice(0, 2), `${lost}.12.abc`);
      await writeFile(part, 'half');
      await s.close();
      open = false;

      s = await testServer([auth, boards, matches, publish], { executor: box, dataDir: dir });
      open = true;
      expect(await blobs.get(lost)).toBeNull();
      expect(await readdir(join(part, '..'))).not.toContain(`${lost}.12.abc`);
      for (const h of live) expect(await blobs.get(h)).not.toBeNull();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('remix', () => {
  it('copies a published game and credits it', async () => {
    await start();
    const d = await make();
    await s.call(at(d, '/publish'), { seq: 1 });
    who = bob;
    expect((await s.call('/api/remix/tapper')).body).toEqual({ available: true });
    const r = (await s.call('/api/remix/tapper', {})).body;
    expect(r).toMatchObject({
      ownerId: bob.id,
      files: files(),
      parent: { slug: 'tapper', author: 'Ada' },
    });
    const out = (await s.call(at(r, '/publish'), { seq: 1 })).body;
    expect((await s.call(`/api/games/${out.slug}`)).body.parent).toEqual({
      slug: 'tapper',
      name: 'Tapper',
      author: 'Ada',
    });
  });

  it('copies first-party games', async () => {
    await start();
    const version = 'a'.repeat(32);
    const dir = join(s.app.config.distDir, 'games', version);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'source.json'), JSON.stringify(files()));
    const inner = s.app.catalog;
    s.app.catalog = {
      ...inner,
      get: async () =>
        ({
          slug: 'first',
          version,
          author: 'Zolvery',
          ownerId: null,
          manifest: { name: 'First' },
        }) as any,
    };
    const r = (await s.call('/api/remix/first', {})).body;
    expect(r.parent).toEqual({ slug: 'first', name: 'First', author: 'Zolvery' });
  });
});

describe('API tokens', () => {
  const bearer = (t: { token: string }) => ({ authorization: `Bearer ${t.token}` });
  async function issue(scope: string) {
    s.app.identify = identify;
    const r = await s.call('/api/tokens', { name: 'laptop', scope }, { cookie: adaCookie });
    expect(r.status).toBe(200);
    return r.body;
  }

  it('act through the shared auth path within their scope', async () => {
    await start();
    const t = await issue('drafts');
    const h = bearer(t);
    expect((await s.call('/api/maker/me', undefined, h)).body).toEqual({ ...ada, scope: 'drafts' });
    const d = (await s.call('/api/maker/games', { files: files() }, h)).body;
    expect((await s.call(at(d, '/publish'), { seq: 1 }, h)).status).toBe(403);
    expect((await s.call(at(d, '/delete'), {}, h)).status).toBe(403);
    // Routes that don't admit tokens refuse them, even beside a session cookie.
    expect((await s.call('/api/tokens', { scope: 'publish' }, h)).status).toBe(403);
    expect((await s.call('/api/account', undefined, { ...h, cookie: adaCookie })).status).toBe(403);

    const full = bearer(await issue('publish'));
    expect((await s.call(at(d, '/publish'), { seq: 1 }, full)).body.ok).toBe(true);
  });

  it('end when revoked or when the maker role ends', async () => {
    await start();
    const cookie = { cookie: adaCookie };
    const t = await issue('drafts');
    expect((await s.call('/api/tokens', { scope: 'admin' }, cookie)).status).toBe(400);
    expect((await s.call('/api/tokens', undefined, cookie)).body[0].token).toBeUndefined();
    await s.call(`/api/tokens/${t.id}/revoke`, {}, cookie);
    expect((await s.call('/api/maker/me', undefined, bearer(t))).status).toBe(401);

    const u = await issue('drafts');
    await s.app.store.run('UPDATE players SET maker = 0 WHERE id = ?', ada.id);
    expect((await s.call('/api/maker/me', undefined, bearer(u))).status).toBe(403);
    expect((await s.call('/api/tokens', { scope: 'drafts' }, cookie)).status).toBe(403);
    await s.app.store.run('UPDATE players SET maker = 1 WHERE id = ?', ada.id);
    const m = await signIn(s, 'mod');
    await s.call(`/api/makers/${ada.id}/remove`, {}, m.headers);
    expect((await s.call('/api/maker/me', undefined, bearer(u))).status).toBe(401);
  });
});

describe('compiler limits', () => {
  it('bounds the queue', async () => {
    const gate = createGate({ queue: 1, waitMs: 1000 });
    const leave = await gate.enter('a');
    const next = gate.enter('b');
    await expect(gate.enter('c')).rejects.toMatchObject({ kind: 'busy' });
    leave();
    (await next)();
    expect(await gate.run('c', async () => 1)).toBe(1);
  });

  it('stops heavy compiles', async () => {
    await start();
    const file = join(s.app.config.distDir, 'kit.json');
    const heavy = createCompiler(file, BUDGET.compile, () => 1e12);
    await expect(heavy.run('a', () => new Promise((r) => setTimeout(r, 80)))).rejects.toThrow(
      /too much memory/,
    );
    let after = false;
    await expect(
      heavy.run('a', async (_, compiled) => {
        await new Promise((r) => setTimeout(r, 80));
        await compiled();
        after = true;
      }),
    ).rejects.toThrow(/too much memory/);
    expect(after).toBe(false);
    // esbuild never settles a build it was stopped in.
    await expect(
      heavy.run('a', async (kit) => {
        for (;;) await compileGame(files(), kit);
      }),
    ).rejects.toThrow(/too much memory/);
    await expect(
      createCompiler(file).run('a', (kit) => compileGame(files(), kit)),
    ).resolves.toBeDefined();
  });

  it.runIf(process.platform === 'linux')('leaves headroom for the largest game', async () => {
    await start();
    const games = fileURLToPath(new URL('../../../../games', import.meta.url));
    const code = (g: Record<string, string | Uint8Array>) =>
      Object.entries(g).reduce((n, [f, b]) => n + (/\.[jt]sx?$/.test(f) ? b.length : 0), 0);
    const all = await Promise.all((await readdir(games)).map((g) => readGame(join(games, g))));
    const largest = all.sort((a, b) => code(b) - code(a))[0];
    let peak = 0;
    const look = () => {
      peak = Math.max(peak, compilerMemory());
    };
    await createCompiler(join(s.app.config.distDir, 'kit.json')).run('a', async (k, compiled) => {
      const watch = setInterval(look, 5);
      try {
        await packGame(largest, k, box, {
          compiled: async () => {
            look();
            for (const f of Object.keys(largest).filter(isTestFile)) {
              await compileTest(largest, f, k);
              look();
            }
            await compiled();
          },
        });
      } finally {
        clearInterval(watch);
      }
    });
    // A quarter of the limit stays free for the kit and games to grow.
    expect(peak).toBeGreaterThan(0);
    expect(peak).toBeLessThan(BUDGET.compile.memoryBytes * 0.75);
  });
});

it('makes slugs', () => {
  expect(slugify('Café Olé!')).toBe('cafe-ole');
  expect(slugify('日本')).toBe('game');
});

describe('interrupted publishing', () => {
  it('leaves remembered listings matching the database', async () => {
    await start();
    const service = s.app.services.get(PUBLISHING);
    const listings = s.app.services.get(LISTINGS);
    let fail: Error | null = new Error('Broken');
    service.onPublish(async (p) => {
      expect(await listings.listedAt(p.slug)).not.toBeNull();
      const e = fail;
      if (e instanceof StoreError) fail = null;
      if (e) throw e;
    });
    const d = await make();
    expect(await listings.listedAt('tapper')).toBeNull();
    expect((await s.call(at(d, '/publish'), { seq: 1 })).status).toBe(500);
    expect(await listings.listedAt('tapper')).toBeNull();
    fail = new StoreError('conflict', 'Again');
    const r = (await s.call(at(d, '/publish'), { seq: 1 })).body;
    expect(r).toMatchObject({ ok: true, slug: 'tapper' });
    expect(await listings.listedAt('tapper')).toBe(r.version.publishedAt);
  });
});
