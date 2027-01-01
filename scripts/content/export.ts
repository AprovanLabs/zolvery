// Copies first-party content out of a backup. See docs/content-export.md.
// Every query names its columns, so nothing about players can come along.
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Json } from '../../packages/kit/src/api';
import { LISTING_FILE, readListing } from '../../packages/kit/src/platform/discovery';
import {
  type Credit,
  ENTRY_FILES,
  type SourceFiles,
  sourceProblem,
} from '../../packages/kit/src/platform/editor';
import { CALENDAR } from '../../packages/kit/src/platform/series';
import type {
  SupplyBatch,
  SupplyDraft,
  SupplySource,
  SupplyState,
} from '../../packages/kit/src/platform/supply';
import { isDay } from '../../packages/kit/src/runtime/check';
import { addDays, platformDay } from '../../packages/kit/src/runtime/day';
import { type Archive, openArchive } from './archive';
import { batchText, type ContentFolder, keepSeed } from './folder';
import { SAMPLE } from './limits';

export interface ExportOptions {
  archive: string;
  folder: ContentFolder;
  /** The repository's `games/`, which decides what is first-party. */
  games: string;
  /** Where public samples go, or null to write none. */
  datasets: string | null;
  /** Draft ids of editor games to copy. */
  take?: string[];
  /** Hand uploads cleared for the public sample, as `<slug>:<day>` or `<slug>:all`. */
  approve?: string[];
  /** Games left out of the public sample. */
  skip?: string[];
  /** The publisher and license behind a fact id. */
  credit?: (fact: string) => string | undefined;
  write: boolean;
  now?: number;
  log?: (line: string) => void;
}

type From = 'upload' | 'supply' | 'generated';

interface StoredDay {
  series: string;
  day: string;
  from: From;
  status: string;
  title?: string;
  backfill?: true;
  content: Json;
}

interface Item extends SupplyDraft {
  state: SupplyState;
  day?: string;
}

/** One line of `datasets/<slug>.jsonl`. */
export interface SampleDay {
  day: string;
  from: From;
  content: Json;
  sources?: SupplySource[];
  credits?: string[];
}

const SLUG = /^[a-z0-9][a-z0-9-]*$/;

/** First-party games by every slug they have had. */
function firstParty(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const slug of readdirSync(dir).sort()) {
    if (!SLUG.test(slug) || !ENTRY_FILES.some((e) => existsSync(join(dir, slug, e)))) continue;
    out.set(slug, slug);
    const listing = join(dir, slug, LISTING_FILE);
    if (!existsSync(listing)) continue;
    for (const old of readListing(readFileSync(listing, 'utf8')).formerly ?? [])
      if (!out.has(old)) out.set(old, slug);
  }
  return out;
}

export function readSample(file: string): SampleDay[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}

const sampleFiles = (dir: string) =>
  existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.jsonl')) : [];

const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const jsonl = (rows: unknown[]) => rows.map((r) => `${JSON.stringify(r)}\n`).join('');

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);

export async function exportContent(o: ExportOptions) {
  const work = mkdtempSync(join(tmpdir(), 'zolvery-export-'));
  try {
    const archive = await openArchive(o.archive, work, !!o.take?.length);
    const db = new DatabaseSync(archive.db, { readOnly: true });
    try {
      run(o, archive, db);
    } finally {
      db.close();
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

function run(o: ExportOptions, archive: Archive, db: DatabaseSync) {
  const log = o.log ?? console.log;
  const all = <T>(sql: string, ...args: (string | number)[]) =>
    db.prepare(sql).all(...args) as unknown as T[];
  const slugs = (sql: string) => new Set(all<{ slug: string }>(sql).map((r) => r.slug));

  const house = firstParty(o.games);
  const makers = slugs(
    'SELECT slug FROM maker_games WHERE slug IS NOT NULL UNION SELECT slug FROM maker_retired',
  );
  const unlisted = slugs('SELECT slug FROM unlisted_games');
  const ours = (slug: string) => house.has(slug) && !makers.has(slug);

  const approve = new Set(o.approve ?? []);
  for (const a of approve) {
    const [slug, day, more] = a.split(':');
    if (more !== undefined || !ours(slug) || !(day === 'all' || isDay(day)))
      throw new Error(`--approve ${a}: use <game>:<YYYY-MM-DD> or <game>:all for a game in games/`);
  }
  const skip = new Set(o.skip ?? []);
  for (const s of skip) if (!house.has(s)) throw new Error(`--skip ${s}: no such game in games/`);

  const stamp = join(o.folder.exported, 'export.json');
  if (existsSync(stamp)) {
    const had = Date.parse(JSON.parse(readFileSync(stamp, 'utf8')).taken);
    if (had > archive.taken)
      throw new Error(`${o.folder.exported} holds an export of a newer backup`);
  }

  // Everything is read and checked before anything is written.
  const games = takeGames(o.take ?? [], all, archive, ours);
  const files = new Map<string, string>();
  files.set('export.json', `${JSON.stringify({ taken: new Date(archive.taken).toISOString() })}\n`);

  const held = [
    ...slugs(
      `SELECT game AS slug FROM supply_batches UNION SELECT game FROM daily_content
       UNION SELECT game FROM generate_days WHERE content IS NOT NULL`,
    ),
  ].sort();
  const left = held.filter((s) => !ours(s)).length;
  const content = new Map<string, { days: StoredDay[]; items: Map<string, Item[]> }>();

  for (const slug of held.filter(ours)) {
    const items = new Map<string, Item[]>();
    let count = 0;
    const batches = all<Omit<SupplyBatch, 'items'>>(
      'SELECT id, game, title, per FROM supply_batches WHERE game = ? ORDER BY at, id',
      slug,
    );
    for (const b of batches) {
      const list = all<{
        fact: string;
        state: SupplyState;
        grp: string | null;
        level: number | null;
        band: number | null;
        shown: string;
        content: string;
        day: string | null;
      }>(
        `SELECT fact, state, grp, level, band, shown, content, day FROM supply_items
         WHERE game = ? AND batch = ? ORDER BY id`,
        slug,
        b.id,
      ).map((r): Item => {
        const { ask, answer, detail, sources } = JSON.parse(r.shown);
        return {
          id: r.fact,
          content: JSON.parse(r.content),
          ask,
          answer,
          ...(detail ? { detail } : {}),
          ...(r.grp ? { group: r.grp } : {}),
          ...(r.level !== null ? { level: r.level } : {}),
          ...(r.band !== null ? { band: r.band } : {}),
          sources,
          state: r.state,
          ...(r.day ? { day: r.day } : {}),
        };
      });
      for (const i of list) if (i.day) items.set(i.day, [...(items.get(i.day) ?? []), i]);
      count += list.length;
      const name = `batches/${b.id.replace(/[^\w.-]/g, '_').replace(/^\./, '_')}.json`;
      if (files.has(name)) throw new Error(`Two batches would be saved as ${name}`);
      files.set(name, batchText({ ...b, items: list }));
    }

    type Row = { series: string; key: string; title: string | null; backfill: number };
    const entry = (r: Row & { content: string }, from: From, status: string): StoredDay => ({
      series: r.series,
      day: r.key,
      from,
      status,
      ...(r.title ? { title: r.title } : {}),
      ...(r.backfill ? { backfill: true as const } : {}),
      content: JSON.parse(r.content),
    });
    const days = [
      ...all<Row & { content: string }>(
        'SELECT series, key, title, backfill, content FROM daily_content WHERE game = ?',
        slug,
      ).map((r) => entry(r, 'upload', 'stored')),
      ...all<Row & { content: string; status: string; stale: number; supplied: number }>(
        `SELECT series, key, title, backfill, content, status, stale IS NOT NULL AS stale, supplied
         FROM generate_days WHERE game = ? AND content IS NOT NULL`,
        slug,
      ).map((r) =>
        entry(r, r.supplied === 1 ? 'supply' : 'generated', r.stale ? 'stale' : r.status),
      ),
    ].sort((a, b) => order(`${a.series} ${a.day}`, `${b.series} ${b.day}`));
    if (days.length) files.set(`days/${slug}.jsonl`, jsonl(days));
    content.set(slug, { days, items });
    log(`${slug}: ${count} supply items, ${days.length} stored days`);
  }
  if (!content.size) log('No stored content for first-party games.');
  if (left) log(`Left out content of ${left} game(s) that are not first-party.`);

  const samples = new Map<string, string>();
  const used = new Set<string>();
  if (o.datasets) {
    // A day ends when the next begins, and an old backup may hold days planned back then.
    const today = platformDay(Math.min(archive.taken, o.now ?? Date.now()));
    const last = addDays(today, -SAMPLE.wait - 1);
    let total = sampleFiles(o.datasets).reduce(
      (n, f) => n + statSync(join(o.datasets!, f)).size,
      0,
    );
    const byGame = new Map<string, SampleDay[]>();
    for (const [slug, { days, items }] of content) {
      const game = house.get(slug)!;
      if (unlisted.has(slug) || unlisted.has(game) || skip.has(slug) || skip.has(game)) continue;
      // An upload replaces whatever else the day holds.
      const served = new Map<string, StoredDay>();
      for (const d of days) {
        if (d.series !== CALENDAR || !isDay(d.day) || d.day > last) continue;
        if (served.get(d.day)?.from !== 'upload') served.set(d.day, d);
      }
      let waiting = 0;
      const list = byGame.get(game) ?? [];
      for (const d of served.values()) {
        if (d.status !== 'stored') continue;
        const line: SampleDay = { day: d.day, from: d.from, content: d.content };
        if (d.from === 'upload') {
          const ok = [`${slug}:${d.day}`, `${slug}:all`].filter((a) => approve.has(a));
          for (const a of ok) used.add(a);
          if (!ok.length) {
            waiting++;
            continue;
          }
        }
        if (d.from === 'supply') {
          const parts = items.get(d.day) ?? [];
          const sources = new Map(parts.flatMap((p) => p.sources).map((s) => [s.url, s]));
          const credits = new Set(parts.map((p) => o.credit?.(p.id)).filter((c) => !!c));
          if (sources.size)
            line.sources = [...sources.values()].map(({ label, url }) => ({ label, url }));
          if (credits.size) line.credits = [...credits] as string[];
        }
        list.push(line);
      }
      byGame.set(game, list);
      if (waiting)
        log(`${slug}: ${waiting} uploaded day(s) need --approve ${slug}:<day> to be sampled`);
    }
    for (const a of approve)
      if (!used.has(a))
        throw new Error(
          `--approve ${a}: no uploaded day there that ended at least ${SAMPLE.wait} days ago`,
        );

    for (const [game, list] of byGame) {
      const file = join(o.datasets, `${game}.jsonl`);
      const had = readSample(file);
      const seen = new Set(had.map((d) => d.day));
      const newest = [...seen].sort().at(-1) ?? '';
      let bytes = existsSync(file) ? statSync(file).size : 0;
      let text = '';
      let added = 0;
      let full = false;
      for (const d of list.sort((a, b) => order(a.day, b.day))) {
        if (seen.has(d.day) || (d.day <= newest && d.from !== 'upload')) continue;
        const line = jsonl([d]);
        const n = Buffer.byteLength(line);
        if (
          had.length + added >= SAMPLE.days ||
          bytes + n > SAMPLE.bytes ||
          total + n > SAMPLE.totalBytes
        ) {
          full = true;
          break;
        }
        seen.add(d.day);
        text += line;
        bytes += n;
        total += n;
        added++;
      }
      if (added) samples.set(file, text);
      if (added || full)
        log(
          `${game}: ${added} day(s) added to the public sample, ${had.length + added} in all${full ? ' (full)' : ''}`,
        );
    }
  } else if (approve.size) throw new Error('--approve needs the public sample');

  for (const g of games) log(`${g.id}: ${g.what} of "${g.name}" to ${join(o.folder.games, g.dir)}`);

  if (!o.write) {
    log(
      `Dry run. Add --yes to write to ${o.folder.root}${samples.size ? ` and ${o.datasets}` : ''}.`,
    );
    return;
  }

  const put = (file: string, data: string | Buffer) => {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    writeFileSync(file, data);
  };
  keepSeed(o.folder);
  const next = `${o.folder.exported}.next`;
  rmSync(next, { recursive: true, force: true });
  for (const [path, text] of files) put(join(next, path), text);
  rmSync(o.folder.exported, { recursive: true, force: true });
  renameSync(next, o.folder.exported);
  for (const g of games) {
    const dir = join(o.folder.games, g.dir);
    rmSync(dir, { recursive: true, force: true });
    for (const [path, f] of Object.entries(g.files))
      put(join(dir, path), typeof f === 'string' ? f : Buffer.from(f.base64, 'base64'));
  }
  if (o.datasets && samples.size) mkdirSync(o.datasets, { recursive: true });
  for (const [file, text] of samples) {
    const had = existsSync(file) ? readFileSync(file, 'utf8') : '';
    appendFileSync(file, (had && !had.endsWith('\n') ? '\n' : '') + text);
  }
  log(`Wrote ${o.folder.exported}.`);
  if (samples.size) log(`Review the new days in ${o.datasets} before committing them.`);
}

function takeGames(
  ids: string[],
  all: <T>(sql: string, ...args: (string | number)[]) => T[],
  archive: Archive,
  ours: (slug: string) => boolean,
) {
  const dirs = new Set<string>();
  return [...new Set(ids)].map((id) => {
    const [g] = all<{
      name: string;
      slug: string | null;
      live: number | null;
      hidden: number;
      parent: string | null;
      parent_slug: string | null;
    }>('SELECT name, slug, live, hidden, parent, parent_slug FROM maker_games WHERE id = ?', id);
    if (!g) throw new Error(`--game ${id}: no such game in this backup`);
    if (g.hidden) throw new Error(`--game ${id}: a moderator hid this game`);
    if (g.parent !== null || g.parent_slug !== null) {
      const c: Partial<Credit> = g.parent ? JSON.parse(g.parent) : {};
      const from = g.parent_slug ?? c.slug ?? '';
      // Remixes of maker games store an empty author.
      if (!c.author || !ours(from))
        throw new Error(`--game ${id}: it remixes a game that is not first-party`);
    }
    let json: string;
    if (g.live !== null) {
      const [v] = all<{ source: string }>(
        'SELECT source FROM maker_versions WHERE game = ? AND number = ?',
        id,
        g.live,
      );
      const file = v && archive.blob(v.source);
      if (!file) throw new Error(`--game ${id}: the source of its live version is missing`);
      json = readFileSync(file, 'utf8');
    } else json = all<{ files: string }>('SELECT files FROM maker_games WHERE id = ?', id)[0].files;
    const files: SourceFiles = JSON.parse(json);
    const bad = sourceProblem(files);
    if (bad) throw new Error(`--game ${id}: ${bad}`);
    const dir = slugify(g.slug ?? g.name) || slugify(id) || 'game';
    if (dirs.has(dir)) throw new Error(`--game ${id}: another game would also go to ${dir}`);
    dirs.add(dir);
    return {
      id,
      dir,
      name: g.name,
      files,
      what: g.live !== null ? `version ${g.live}` : 'draft',
    };
  });
}
