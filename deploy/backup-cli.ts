import type { Scope } from '../apps/server/src/core/db/schema';
import { command } from './command';

/**
 * Turns on `migrate` and remote storage. Hosts take a working `migrate` to mean
 * that this release can move to remote storage, so leave it off until every
 * feature runs on Aurora DSQL. While off, `migrate` exits 2.
 */
const REMOTE = false;

/** Every feature's migrations as JSON, filled in by scripts/build.ts. */
declare const ZOLVERY_MIGRATIONS: string | undefined;

const scopes = (): Scope[] => {
  if (typeof ZOLVERY_MIGRATIONS === 'undefined')
    throw new Error('This zolvery-backup was built without migrations');
  return JSON.parse(ZOLVERY_MIGRATIONS);
};

process.exit(await command(process.argv.slice(2), { remote: REMOTE, scopes }));
