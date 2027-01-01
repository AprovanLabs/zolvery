/**
 * Migration steps written before Aurora DSQL could hold live data, by scope. A new
 * database builds these in one go, so they need no `dsql` form. The counts are
 * frozen: a live database applies every later step one at a time, and a test fails
 * when one of these changes. Give a later step its `dsql` form.
 */
export const BASELINE: Readonly<Record<string, number>> = Object.freeze({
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
  tables: 9,
  usage: 1,
});
