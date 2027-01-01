import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { buffer } from 'node:stream/consumers';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { stepSql } from '../../apps/server/src/core/db/store';
import generate from '../../apps/server/src/generate';
import matches from '../../apps/server/src/matches';
import publish from '../../apps/server/src/publish';
import supply from '../../apps/server/src/supply';
import { end, entry } from '../../deploy/tar';
import { batchProblem } from '../../packages/kit/src/platform/supply';
import { addDays } from '../../packages/kit/src/runtime/day';
import { type ExportOptions, exportContent, readSample } from './export';
import {
  type ContentFolder,
  contentFolder,
  delivered,
  keepSeed,
  readSeed,
  takenIds,
} from './folder';
import { SAMPLE } from './limits';

const TODAY = '2027-03-01';
const NOW = Date.parse(`${TODAY}T00:00:00Z`);
const ago = (n: number) => addDays(TODAY, -n);
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

let root: string;
let db: DatabaseSync;
let blobs: Map<string, Buffer>;
let folder: ContentFolder;
let lines: string[];

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'export-'));
  folder = contentFolder(join(root, 'private'));
  blobs = new Map();
  lines = [];
  for (const slug of ['quiz', 'other']) {
    mkdirSync(join(root, 'games', slug), { recursive: true });
    writeFileSync(join(root, 'games', slug, 'game.tsx'), '');
  }
  writeFileSync(join(root, 'games/quiz/listing.json'), '{"formerly":["old-quiz"]}');
  db = new DatabaseSync(join(root, 'db'), { enableForeignKeyConstraints: false });
  for (const f of [matches, generate, supply, publish])
    for (const step of f.migrations ?? []) db.exec(stepSql(step));
  db.exec(
    "CREATE TABLE players (id TEXT, email TEXT); INSERT INTO players VALUES ('p1', 'p1@example.com')",
  );
});
afterEach(() => {
  db.close();
  rmSync(root, { recursive: true, force: true });
});

async function archive(taken = NOW) {
  const copy = join(root, 'copy');
  rmSync(copy, { force: true });
  db.prepare('VACUUM INTO ?').run(copy);
  const files = new Map([['zolvery.db', readFileSync(copy)], ...blobs]);
  const parts: Buffer[] = [];
  for (const [name, b] of files) parts.push(await buffer(entry(`data/${name}`, b.length, [b])));
  const m = Buffer.from(
    JSON.stringify({
      format: 1,
      created: new Date(taken).toISOString(),
      migrations: {},
      files: Object.fromEntries([...files].map(([n, b]) => [n, sha(b)])),
    }),
  );
  parts.push(await buffer(entry('manifest.json', m.length, [m])), end());
  const file = join(root, 'backup.tar.gz');
  writeFileSync(file, gzipSync(Buffer.concat(parts)));
  return file;
}

async function run(o: Partial<ExportOptions> = {}) {
  await exportContent({
    archive: o.archive ?? (await archive()),
    folder,
    games: join(root, 'games'),
    datasets: join(root, 'datasets'),
    credit: (id) => (id === 'f1' ? 'Wikidata (CC0 1.0)' : undefined),
    write: true,
    now: NOW,
    log: (l) => lines.push(l),
    ...o,
  });
}

const sample = (slug = 'quiz') => readSample(join(root, 'datasets', `${slug}.jsonl`));
const kept = (path: string) => readFileSync(join(folder.exported, path), 'utf8');
const everything = (dir: string) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => readFileSync(join(e.parentPath, e.name), 'utf8'))
    .join('\n');

function day(key: string, o: Record<string, string | number | null> = {}) {
  const r = { game: 'quiz', series: 'daily', status: 'stored', stale: null, supplied: 0, ...o };
  db.prepare(
    `INSERT INTO generate_days (game, series, key, status, stale, supplied, content, error, model, at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'some-error', 'some-model', 0)`,
  ).run(
    r.game,
    r.series,
    key,
    r.status,
    r.stale,
    r.supplied,
    JSON.stringify(o.content ?? `made ${key}`),
  );
}
const upload = (key: string, game = 'quiz') =>
  db
    .prepare('INSERT INTO daily_content (game, key, content) VALUES (?, ?, ?)')
    .run(game, key, JSON.stringify(`upload ${key}`));

function batch(game = 'quiz', id = 'q1') {
  db.prepare('INSERT INTO supply_batches VALUES (?, ?, ?, 1, 0)').run(id, game, 'Q1');
  const add = db.prepare(
    `INSERT INTO supply_items (game, batch, fact, hash, state, grp, level, shown, content, day)
     VALUES (?, ?, ?, ?, ?, 'Space', 2, ?, ?, ?)`,
  );
  const shown = JSON.stringify({
    ask: 'When?',
    answer: '1969',
    sources: [{ label: 'Wikidata', url: 'https://www.wikidata.org/wiki/Q1' }],
  });
  add.run(game, id, 'f1', 'h1', 'approved', shown, '"one"', ago(20));
  add.run(game, id, 'f2', 'h2', 'rejected', shown, '"two"', null);
}

function maker(id: string, o: Record<string, string | number | null> = {}) {
  const r: Record<string, string | number | null> = {
    name: 'My Game',
    slug: null,
    live: null,
    hidden: 0,
    parent: null,
    parent_slug: null,
    ...o,
  };
  db.prepare(
    `INSERT INTO maker_games (id, owner, name, slug, live, hidden, parent, parent_slug, files, digest, created, updated)
     VALUES (?, 'p1', ?, ?, ?, ?, ?, ?, ?, 'd', 0, 0)`,
  ).run(
    id,
    r.name,
    r.slug,
    r.live,
    r.hidden,
    r.parent,
    r.parent_slug,
    JSON.stringify({ 'game.tsx': `draft ${id}`, 'art/a.png': { base64: 'AAEC' } }),
  );
}

describe('export-content', () => {
  it('writes nothing without --yes', async () => {
    day(ago(20));
    await run({ write: false });
    expect(existsSync(folder.root)).toBe(false);
    expect(existsSync(join(root, 'datasets'))).toBe(false);
    expect(lines.join('\n')).toContain('Dry run');
  });

  it('keeps a full private copy that drafting reads', async () => {
    batch();
    day(ago(20), { supplied: 1 });
    day(ago(-5));
    day(ago(-4), { supplied: 2 });
    upload(ago(-6));
    await run();
    const b = JSON.parse(kept('batches/q1.json'));
    expect(batchProblem(b)).toBeNull();
    expect(b.items.map((i: any) => [i.id, i.state, i.day])).toEqual([
      ['f1', 'approved', ago(20)],
      ['f2', 'rejected', undefined],
    ]);
    const days = kept('days/quiz.jsonl')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    expect(days.map((d) => d.from)).toEqual(['supply', 'generated', 'generated', 'upload']);
    expect(everything(folder.root)).not.toMatch(/some-error|some-model|example\.com/);

    const none = join(root, 'none');
    expect([...takenIds(folder, 'quiz', 'q1', none)]).toEqual(['f1', 'f2']);
    expect(delivered(folder, 'q1', none)).toBe(true);
    expect(readSeed(folder)).toBeTruthy();
  });

  it('samples only served days that ended a week ago', async () => {
    batch();
    day(ago(20), { supplied: 1, content: 'one' });
    day(ago(19), { status: 'held' });
    day(ago(18), { stale: 'v2' });
    day(ago(17), { status: 'dropped' });
    day('x', { series: 'pack' });
    day(ago(8));
    day(ago(7));
    day(ago(-1));
    await run();
    expect(sample()).toEqual([
      {
        day: ago(20),
        from: 'supply',
        content: 'one',
        sources: [{ label: 'Wikidata', url: 'https://www.wikidata.org/wiki/Q1' }],
        credits: ['Wikidata (CC0 1.0)'],
      },
      { day: ago(8), from: 'generated', content: `made ${ago(8)}` },
    ]);
  });

  it('counts age from when the backup was taken', async () => {
    day(ago(20));
    await run({ archive: await archive(NOW - 15 * 86400_000) });
    expect(sample()).toEqual([]);
  });

  it('samples hand uploads only once approved', async () => {
    day(ago(20));
    upload(ago(20));
    day(ago(19));
    await run();
    expect(sample().map((d) => d.day)).toEqual([ago(19)]);
    await run({ approve: [`quiz:${ago(20)}`] });
    expect(sample()[1]).toEqual({ day: ago(20), from: 'upload', content: `upload ${ago(20)}` });
    await expect(run({ approve: [`quiz:${ago(19)}`] })).rejects.toThrow('no uploaded day');
  });

  it('leaves out maker games, unlisted games, and skipped games', async () => {
    maker('m1', { slug: 'other' });
    db.exec("INSERT INTO maker_retired VALUES ('gone')");
    mkdirSync(join(root, 'games/gone'));
    writeFileSync(join(root, 'games/gone/game.tsx'), '');
    for (const g of ['other', 'gone', 'unknown']) upload(ago(20), g);
    batch('other', 'theirs');
    day(ago(20), { game: 'old-quiz' });
    await run({ skip: ['quiz'] });
    expect(sample()).toEqual([]);
    db.exec("INSERT INTO unlisted_games VALUES ('quiz', 0)");
    await run();
    expect(sample()).toEqual([]);
    expect(readdirSync(join(folder.exported, 'days'))).toEqual(['old-quiz.jsonl']);
    db.exec('DELETE FROM unlisted_games');
    await run();
    expect(sample()).toHaveLength(1);
  });

  it('appends up to the cap and then stops', async () => {
    for (let i = 200; i > 100; i--) day(ago(i));
    day(ago(150), { game: 'other', content: 'x'.repeat(SAMPLE.bytes - 200) });
    day(ago(149), { game: 'other', content: 'x'.repeat(500) });
    day(ago(148), { game: 'other' });
    await run();
    expect(sample()).toHaveLength(SAMPLE.days);
    expect(sample()[0].day).toBe(ago(200));
    expect(sample('other')).toHaveLength(1);
    const before = readFileSync(join(root, 'datasets/quiz.jsonl'), 'utf8');
    day(ago(50));
    await run();
    expect(readFileSync(join(root, 'datasets/quiz.jsonl'), 'utf8')).toBe(before);
  });

  it('refuses an older backup and a damaged one', async () => {
    await run();
    await expect(run({ archive: await archive(NOW - 1000) })).rejects.toThrow('newer backup');
    const bad = join(root, 'bad');
    writeFileSync(bad, 'nope');
    await expect(run({ archive: bad })).rejects.toThrow();
  });

  it('copies only the games named', async () => {
    maker('-abc');
    maker('unnamed', { name: 'Unnamed' });
    maker('pub', { slug: 'live-one', live: 1 });
    const src = Buffer.from(JSON.stringify({ 'game.tsx': 'live source' }));
    blobs.set(`published/${sha(src).slice(0, 2)}/${sha(src)}`, src);
    db.prepare(
      `INSERT INTO maker_versions (game, number, version, note, reset, published, digest, source, manifest, rules, frame, headers)
       VALUES ('pub', 1, 'v1', 'private note', 0, 0, 'd', ?, '{}', 'r', 'f', '{}')`,
    ).run(sha(src));
    await run();
    expect(existsSync(folder.games)).toBe(false);
    await run({ take: ['-abc', 'pub'] });
    expect(readdirSync(folder.games).sort()).toEqual(['live-one', 'my-game']);
    expect(readFileSync(join(folder.games, 'live-one/game.tsx'), 'utf8')).toBe('live source');
    expect([...readFileSync(join(folder.games, 'my-game/art/a.png'))]).toEqual([0, 1, 2]);
    expect(everything(folder.games)).not.toMatch(/unnamed|private note|p1/);
    await expect(run({ take: ['nope'] })).rejects.toThrow('no such game');
  });

  it('refuses remixes of maker games and hidden games', async () => {
    const credit = (slug: string, author: string) => JSON.stringify({ slug, name: 'N', author });
    maker('a', { parent: credit('quiz', 'Zolvery'), parent_slug: 'quiz' });
    maker('b', { parent: credit('theirs', ''), parent_slug: 'theirs' });
    maker('c', { parent: credit('', 'a former maker') });
    maker('d', { hidden: 1 });
    await run({ take: ['a'] });
    for (const id of ['b', 'c'])
      await expect(run({ take: [id] })).rejects.toThrow('not first-party');
    await expect(run({ take: ['d'] })).rejects.toThrow('hid');
  });
});

describe('private content folder', () => {
  it('must be outside the repository', () => {
    expect(() => contentFolder('apps/server/src/supply/batches')).toThrow('inside the repository');
    expect(() => contentFolder(join(root, 'x'), root)).toThrow('inside the repository');
  });

  it('keeps one seed and lets a local draft be redone', () => {
    expect(keepSeed(folder)).toBe(keepSeed(folder));
    mkdirSync(folder.batches);
    writeFileSync(
      join(folder.batches, 'n.json'),
      JSON.stringify({ id: 'n', game: 'quiz', items: [{ id: 'f9' }] }),
    );
    const none = join(root, 'none');
    expect(takenIds(folder, 'quiz', '', none).has('f9')).toBe(true);
    expect(takenIds(folder, 'quiz', 'n', none).has('f9')).toBe(false);
    expect(delivered(folder, 'n', none)).toBe(false);
  });
});
