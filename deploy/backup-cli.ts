// `REMOTE` turns on `migrate` and remote storage. While off, `migrate` exits 2.
import { REMOTE } from '../apps/server/src/core/db/remote';
import type { Scope } from '../apps/server/src/core/db/schema';
import { command } from './command';

/** Every feature's migrations as JSON, filled in by scripts/build.ts. */
declare const ZOLVERY_MIGRATIONS: string | undefined;

const scopes = (): Scope[] => {
  if (typeof ZOLVERY_MIGRATIONS === 'undefined')
    throw new Error('This zolvery-backup was built without migrations');
  return JSON.parse(ZOLVERY_MIGRATIONS);
};

process.exit(await command(process.argv.slice(2), { remote: REMOTE, scopes }));
