/**
 * Folders of `apps/server/src` whose SQL isn't portable yet. Remove a folder once its
 * SQL is ported: that turns on the SQL check, DSQL's limits, and forced conflicts for
 * its tests, and includes them in `pnpm test:pg`.
 */
export const PENDING: readonly string[] = [
  'archive',
  'assist',
  'auth',
  'billing',
  'boards',
  'discovery',
  'favorites',
  'feedback',
  'flags',
  'generate',
  'matches',
  'moderation',
  'notifications',
  'pictures',
  'previews',
  'publish',
  'replay',
  'review',
  'stats',
  'supply',
  'tables',
  'usage',
];

/**
 * Steps written before DSQL support, by scope. A new database builds these in one go,
 * so they need no `dsql` form. Until DSQL holds live data, a step that rebuilds a
 * table may be counted here in place of a `dsql` form. After that, never raise them.
 */
export const BASELINE: Readonly<Record<string, number>> = {
  archive: 2,
  assist: 3,
  auth: 5,
  billing: 4,
  boards: 2,
  discovery: 1,
  favorites: 1,
  feedback: 2,
  flags: 1,
  generate: 4,
  matches: 9,
  moderation: 3,
  notifications: 2,
  pictures: 1,
  publish: 6,
  review: 4,
  stats: 1,
  supply: 2,
  tables: 8,
  usage: 1,
};
