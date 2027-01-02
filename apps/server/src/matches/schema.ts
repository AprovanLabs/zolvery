import { EARLIER_RULES } from './earlier';

export const MATCHES_SQL = `
CREATE TABLE match_versions (
  version TEXT PRIMARY KEY, manifest TEXT NOT NULL, frame TEXT NOT NULL
);
CREATE TABLE matches (
  id TEXT PRIMARY KEY,
  game TEXT NOT NULL,
  version TEXT NOT NULL REFERENCES match_versions (version),
  mode TEXT NOT NULL,
  day TEXT NOT NULL,
  status TEXT NOT NULL,
  ranked INTEGER NOT NULL,
  solo INTEGER NOT NULL,
  daily INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  state TEXT,
  result TEXT,
  started INTEGER NOT NULL,
  touched INTEGER NOT NULL,
  ended INTEGER,
  expires INTEGER NOT NULL
);
CREATE INDEX matches_game ON matches (game, started);
CREATE INDEX matches_open ON matches (expires) WHERE status = 'open';
CREATE INDEX matches_kept ON matches (ended) WHERE status != 'open' AND state IS NOT NULL;
CREATE TABLE match_seats (
  match TEXT NOT NULL REFERENCES matches (id) ON DELETE CASCADE,
  seat INTEGER NOT NULL,
  player TEXT,
  name TEXT NOT NULL,
  bot TEXT,
  won INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (match, seat)
);
CREATE INDEX match_seats_player ON match_seats (player, match) WHERE player IS NOT NULL;
CREATE TABLE match_moves (
  match TEXT NOT NULL REFERENCES matches (id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  seat INTEGER NOT NULL,
  move TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (match, seq)
);
CREATE TABLE daily_attempts (
  game TEXT NOT NULL, player TEXT NOT NULL, day TEXT NOT NULL,
  used INTEGER NOT NULL, match TEXT NOT NULL,
  PRIMARY KEY (game, player, day)
);
CREATE INDEX daily_attempts_player ON daily_attempts (player);
CREATE TABLE daily_content (
  game TEXT NOT NULL, day TEXT NOT NULL, content TEXT NOT NULL,
  PRIMARY KEY (game, day)
);
CREATE TABLE match_secrets (name TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

/** Characters of moves logged for each match. */
export const LOGGED_SQL = `
ALTER TABLE matches ADD COLUMN logged INTEGER NOT NULL DEFAULT 0;
UPDATE matches SET logged = (SELECT coalesce(sum(length(move)), 0) FROM match_moves WHERE match = matches.id)
  WHERE state IS NOT NULL;
`;

/** The seat that conceded an open match, until its forfeit is scored. */
export const CONCEDED_SQL = `
ALTER TABLE matches ADD COLUMN conceded INTEGER;
CREATE INDEX matches_conceded ON matches (id) WHERE conceded IS NOT NULL AND status = 'open';
`;

/** SHA-256 of each version's rules program, to carry matches over to a rebuild. */
export const RULES_SQL = `
CREATE TABLE match_rules (version TEXT PRIMARY KEY, digest TEXT NOT NULL);
${EARLIER_RULES.map(([v, d]) => `INSERT INTO match_rules VALUES ('${v}', '${d}');`).join('\n')}
`;

/** Marks casual matches, which never count, and those players' devices may run. */
export const CASUAL_SQL = `
ALTER TABLE matches ADD COLUMN casual INTEGER NOT NULL DEFAULT 0;
ALTER TABLE matches ADD COLUMN direct INTEGER NOT NULL DEFAULT 0;
`;

/** Bot moves played in a row so far, while the server owes a match more of them. */
export const BOTTING_SQL = `
ALTER TABLE matches ADD COLUMN botting INTEGER;
CREATE INDEX matches_botting ON matches (id) WHERE botting IS NOT NULL AND status = 'open';
`;

/** Columns every table of series entries starts with. */
export const ENTRY_COLUMNS = `
  game TEXT NOT NULL,
  series TEXT NOT NULL DEFAULT 'daily',
  key TEXT NOT NULL,
  title TEXT,
  added INTEGER NOT NULL DEFAULT 0,
  backfill INTEGER NOT NULL DEFAULT 0,`;

/** Rebuilds a table of daily content keyed by `(game, day)` as one keyed by entry. */
export const entryTableSql = (table: string, columns: string, names: string, added = '0') => `
CREATE TABLE ${table}_next (${ENTRY_COLUMNS}
  ${columns},
  PRIMARY KEY (game, series, key)
);
INSERT INTO ${table}_next (game, series, key, added, ${names})
  SELECT game, 'daily', day, ${added}, ${names} FROM ${table};
DROP TABLE ${table};
ALTER TABLE ${table}_next RENAME TO ${table};
`;

/** Keys content and daily matches by series entry. Every existing day joins the calendar. */
export const SERIES_SQL = `${entryTableSql('daily_content', 'content TEXT NOT NULL', 'content')}
ALTER TABLE matches ADD COLUMN series TEXT;
ALTER TABLE matches ADD COLUMN entry TEXT;
UPDATE matches SET series = 'daily', entry = day WHERE daily = 1;
CREATE INDEX matches_entry ON matches (game, series, entry) WHERE casual = 1 AND series IS NOT NULL;
`;

/** Every entry anyone started a match of. Outlives attempts and replays. */
export const PLAYED_SQL = `
CREATE TABLE played_entries (
  game TEXT NOT NULL, series TEXT NOT NULL, key TEXT NOT NULL,
  PRIMARY KEY (game, series, key)
) WITHOUT ROWID;
INSERT OR IGNORE INTO played_entries
  SELECT game, series, entry FROM matches WHERE series IS NOT NULL AND entry IS NOT NULL;
INSERT OR IGNORE INTO played_entries SELECT game, 'daily', day FROM daily_attempts;
`;

/** The order matches were made in, to break ties between equal times. */
export const ARRIVAL_SQL = `
ALTER TABLE matches ADD COLUMN arrival INTEGER NOT NULL DEFAULT 0;
CREATE INDEX matches_arrival ON matches (arrival);
`;

/**
 * `match_content` holds a match's content, which never changes, apart from the
 * state each move rewrites. `matches.apart` is its size in bytes. `match_jobs`
 * records bulk changes decided in a transaction and finished after it, for
 * matches of the game whose `arrival` is at most `upto`.
 */
export const APART_SQL = `
ALTER TABLE matches ADD COLUMN apart INTEGER NOT NULL DEFAULT 0;
CREATE TABLE match_content (
  match TEXT PRIMARY KEY REFERENCES matches (id) ON DELETE CASCADE,
  content TEXT NOT NULL
);
CREATE TABLE match_jobs (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  game TEXT NOT NULL,
  series TEXT,
  entry TEXT,
  match TEXT,
  upto INTEGER NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX match_jobs_game ON match_jobs (game, kind);
`;

/**
 * Marks daily matches started without an account, which don't count unless claimed. Null for
 * all others, so adding the column rewrites no rows.
 */
export const GUEST_SQL = `
ALTER TABLE matches ADD COLUMN guest INTEGER;
`;

/**
 * Marks matches at tables Zolvery filled with players who were looking for a game. Null
 * for all others, so adding the column rewrites no rows.
 */
export const MATCHED_SQL = `
ALTER TABLE matches ADD COLUMN matched INTEGER;
`;
