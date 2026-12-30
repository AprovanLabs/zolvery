import { createHash, randomBytes } from 'node:crypto';
import type { Credit, MakerGame, SourceFiles, VersionInfo } from 'zolvery/platform';
import type { Manifest, ManifestBoard } from 'zolvery/runtime';
import type { Store } from '../core/store';

export const MIGRATIONS = [
  `CREATE TABLE maker_games (
    id TEXT PRIMARY KEY,
    owner TEXT NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    slug TEXT UNIQUE,
    live INTEGER,
    hidden INTEGER NOT NULL DEFAULT 0,
    parent TEXT,
    parent_slug TEXT,
    seq INTEGER NOT NULL DEFAULT 1,
    files TEXT NOT NULL,
    digest TEXT NOT NULL,
    created INTEGER NOT NULL,
    updated INTEGER NOT NULL
  );
  CREATE INDEX maker_games_owner ON maker_games (owner, updated);
  CREATE INDEX maker_games_parent ON maker_games (parent_slug);
  CREATE TABLE maker_versions (
    game TEXT NOT NULL REFERENCES maker_games (id) ON DELETE CASCADE,
    number INTEGER NOT NULL,
    version TEXT NOT NULL UNIQUE,
    note TEXT NOT NULL,
    reset INTEGER NOT NULL,
    published INTEGER NOT NULL,
    digest TEXT NOT NULL,
    source TEXT NOT NULL,
    manifest TEXT NOT NULL,
    rules TEXT NOT NULL,
    frame TEXT NOT NULL,
    headers TEXT NOT NULL,
    guide TEXT,
    icon TEXT,
    icon_type TEXT,
    PRIMARY KEY (game, number)
  );
  CREATE TABLE maker_retired (slug TEXT PRIMARY KEY);`,
  `CREATE TABLE maker_boards (
    game TEXT NOT NULL REFERENCES maker_games (id) ON DELETE CASCADE,
    board TEXT NOT NULL,
    def TEXT NOT NULL,
    PRIMARY KEY (game, board)
  );
  INSERT OR REPLACE INTO maker_boards
    SELECT v.game, json_extract(b.value, '$.id'), b.value
    FROM maker_versions v JOIN maker_games g ON g.id = v.game, json_each(v.manifest, '$.boards') b
    ORDER BY v.number = g.live, v.number;`,
  // Games live before review existed stay listed.
  `ALTER TABLE maker_games ADD COLUMN listed INTEGER;
  ALTER TABLE maker_versions ADD COLUMN approved INTEGER NOT NULL DEFAULT 0;
  UPDATE maker_games SET listed = (SELECT MIN(published) FROM maker_versions WHERE game = maker_games.id)
    WHERE live IS NOT NULL;
  UPDATE maker_versions SET approved = 1;
  CREATE TABLE maker_key (key TEXT NOT NULL);
  INSERT INTO maker_key VALUES (lower(hex(randomblob(32))));`,
];

export const newId = () => randomBytes(9).toString('base64url');
export const sha = (s: string) => createHash('sha256').update(s).digest('hex');

/** Canonical JSON of a folder, so equal folders have equal digests. */
export const serialize = (files: SourceFiles) =>
  JSON.stringify(
    Object.fromEntries(
      Object.keys(files)
        .sort()
        .map((k) => {
          const f = files[k];
          return [k, typeof f === 'string' ? f : { base64: f.base64 }];
        }),
    ),
  );

export interface GameRow {
  id: string;
  owner: string;
  name: string;
  slug: string | null;
  live: number | null;
  hidden: number;
  parent: string | null;
  parent_author: string | null;
  seq: number;
  digest: string;
  updated: number;
  live_version: string | null;
  live_digest: string | null;
  live_icon: string | null;
  live_manifest: string | null;
  listed: number | null;
}

export interface VersionRow {
  game: string;
  number: number;
  version: string;
  note: string;
  reset: number;
  published: number;
  digest: string;
  source: string;
  manifest: string;
  rules: string;
  frame: string;
  headers: string;
  guide: string | null;
  icon: string | null;
  icon_type: string | null;
  approved: number;
}

// A maker's credit follows their current name. First-party credits keep the stored one.
// A hidden maker's games are hidden with them.
const GAMES = `SELECT g.id, g.owner, g.name, g.slug, g.live, (g.hidden OR o.hidden) AS hidden,
  g.parent, CASE WHEN pp.hidden THEN 'a former maker' ELSE pp.name END AS parent_author, g.seq, g.digest, g.updated, g.listed, v.version AS live_version, v.digest AS live_digest,
  v.icon AS live_icon, v.manifest AS live_manifest
  FROM maker_games g JOIN players o ON o.id = g.owner LEFT JOIN maker_versions v ON v.game = g.id AND v.number = g.live
  LEFT JOIN maker_games pg ON pg.slug = g.parent_slug
  LEFT JOIN players pp ON pp.id = pg.owner`;

export const iconUrl = (version: string, icon: string | null) =>
  icon ? `/g/${version}/icon` : null;

export const creditOf = (g: GameRow): Credit | null => {
  if (!g.parent) return null;
  const c: Credit = JSON.parse(g.parent);
  return g.parent_author ? { ...c, author: g.parent_author } : c;
};

export const toMakerGame = (g: GameRow): MakerGame => ({
  id: g.id,
  name: g.name,
  ownerId: g.owner,
  slug: g.slug,
  icon: g.live_version ? iconUrl(g.live_version, g.live_icon) : null,
  hidden: !!g.hidden,
  updatedAt: g.updated,
  live: g.live,
  changed: g.live_digest !== g.digest,
  parent: creditOf(g),
});

export const toVersion = (v: VersionRow, live: number | null): VersionInfo => ({
  number: v.number,
  version: v.version,
  name: (JSON.parse(v.manifest) as Manifest).name,
  note: v.note,
  publishedAt: v.published,
  reset: !!v.reset,
  current: v.number === live,
});

export function makerDb(db: Store) {
  return {
    game: (id: string) => db.get<GameRow>(`${GAMES} WHERE g.id = ?`, id),
    bySlug: (slug: string) => db.get<GameRow>(`${GAMES} WHERE g.slug = ?`, slug),
    owned: (owner: string) =>
      db.all<GameRow>(`${GAMES} WHERE g.owner = ? ORDER BY g.updated DESC`, owner),
    published: (limit: number, listedOnly = false) =>
      db.all<GameRow>(
        `${GAMES} WHERE g.live IS NOT NULL ${listedOnly ? 'AND g.listed IS NOT NULL' : ''} ORDER BY v.published DESC LIMIT ?`,
        limit,
      ),
    key: () => db.get<{ key: string }>('SELECT key FROM maker_key')!.key,
    /** What decides whether a version's files are public. */
    exposure: (v: string) =>
      db.get<{ approved: number; listed: number | null; icon: string | null }>(
        `SELECT v.approved, v.icon, g.listed FROM maker_versions v JOIN maker_games g ON g.id = v.game
         WHERE v.version = ?`,
        v,
      ),
    files: (id: string) =>
      db.get<{ files: string }>('SELECT files FROM maker_games WHERE id = ?', id)?.files ?? '{}',
    version: (game: string, n: number) =>
      db.get<VersionRow>('SELECT * FROM maker_versions WHERE game = ? AND number = ?', game, n),
    byVersion: (v: string) =>
      db.get<VersionRow>('SELECT * FROM maker_versions WHERE version = ?', v),
    retired: (slug: string) => !!db.get('SELECT 1 FROM maker_retired WHERE slug = ?', slug),
    /** Those of `blobs` that any version uses. Every other blob is removed. */
    used: (blobs: string[]) =>
      new Set(
        db
          .all<{ b: string }>(
            `WITH asked AS (SELECT value FROM json_each(?))
             SELECT source AS b FROM maker_versions WHERE source IN asked
             UNION SELECT rules FROM maker_versions WHERE rules IN asked
             UNION SELECT frame FROM maker_versions WHERE frame IN asked
             UNION SELECT icon FROM maker_versions WHERE icon IN asked`,
            JSON.stringify(blobs),
          )
          .map((r) => r.b),
      ),
    versions: (game: string) =>
      db.all<VersionRow>(
        `SELECT number, version, note, reset, published, manifest, approved FROM maker_versions
         WHERE game = ? ORDER BY number DESC`,
        game,
      ),
    latest: (game: string) =>
      db.get<{ n: number | null }>(
        'SELECT MAX(number) AS n FROM maker_versions WHERE game = ?',
        game,
      )?.n ?? 0,
    /** The definition each board's stored results follow, even after a version drops it. */
    boards: (game: string): ManifestBoard[] =>
      db
        .all<{ def: string }>('SELECT def FROM maker_boards WHERE game = ? ORDER BY board', game)
        .map((r) => JSON.parse(r.def)),
    keepBoards(game: string, boards: ManifestBoard[]) {
      for (const b of boards)
        db.run(
          'INSERT OR REPLACE INTO maker_boards VALUES (?, ?, ?)',
          game,
          b.id,
          JSON.stringify(b),
        );
    },
    remixes: (slug: string, listedOnly = false) =>
      db.get<{ n: number }>(
        `SELECT COUNT(*) AS n FROM maker_games g JOIN players o ON o.id = g.owner
         WHERE parent_slug = ? AND live IS NOT NULL AND g.hidden = 0 AND o.hidden = 0${listedOnly ? ' AND g.listed IS NOT NULL' : ''}`,
        slug,
      )!.n,
  };
}
export type MakerDb = ReturnType<typeof makerDb>;
