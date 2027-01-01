// The commands of zolvery-backup.
import { createReadStream, createWriteStream, existsSync, mkdirSync } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { dataDirOf } from '../apps/server/src/core/config';
import { isRemote, type Placement, placementOf } from '../apps/server/src/core/db/remote';
import type { Scope } from '../apps/server/src/core/db/schema';
import { WORK_DIR } from '../apps/server/src/core/store';
import { createBackup, type Manifest, migrateRemote, type Remote, restoreBackup } from './backup';

export interface Options {
  /** Turns on `migrate` and remote storage. */
  remote: boolean;
  /** The migrations of this build. */
  scopes: () => readonly Scope[];
  env?: NodeJS.ProcessEnv;
  say?: (s: string) => void;
  placement?: (env: NodeJS.ProcessEnv) => Placement;
}

const REBUILD = '--rebuild-schema';

const usage = (remote: boolean) => `Usage:
  zolvery-backup create [file]          Write a backup of DATA_DIR (default: stdout)
  zolvery-backup restore [file] --yes   Replace DATA_DIR with a backup (default: stdin)${
    remote
      ? '\n    --rebuild-schema                    Rebuild a remote schema newer than this build' +
        '\n  zolvery-backup migrate [--yes]        Apply schema steps to the remote database'
      : ''
  }
Without --yes, restore only verifies the backup${remote ? ' and migrate only lists the steps' : ''}.`;

const describe = (m: Manifest) =>
  `backup from ${m.created} with ${Object.keys(m.files).length - 1} stored files`;

/** Runs one command and returns its exit code. */
export async function command(args: string[], o: Options): Promise<number> {
  const say = o.say ?? ((s: string) => console.error(s));
  try {
    return await run(args, o, say);
  } catch (e) {
    say(`zolvery-backup: ${e instanceof Error ? e.message : e}`);
    return 1;
  }
}

async function run(args: string[], o: Options, say: (s: string) => void): Promise<number> {
  const env = o.env ?? process.env;
  const yes = args.includes('--yes');
  const given = args.filter((a) => a !== '--yes');
  const rebuild = o.remote && given[0] === 'restore' && given.includes(REBUILD);
  const [name, file = '-', ...rest] = rebuild ? given.filter((a) => a !== REBUILD) : given;
  const remote = (): Remote | null => {
    if (!o.remote) return null;
    const placement = (o.placement ?? placementOf)(env);
    return isRemote(placement) ? { placement, scopes: o.scopes(), say, rebuild } : null;
  };

  if (o.remote && name === 'migrate') {
    // Hosts read exit code 2 as a release without this command, so never use it here.
    if (args.filter((a) => a !== '--yes').length > 1)
      throw new Error('Usage: zolvery-backup migrate [--yes]');
    const dataDir = dataDirOf(env);
    const r = remote();
    const { pending, fresh } = await migrateRemote(dataDir, r, yes);
    if (!r) {
      say('Nothing to migrate: SQLite migrates when the server starts.');
      return 0;
    }
    for (const p of pending)
      say(`${yes ? 'Applied' : 'Pending'} ${p.scope}: steps ${p.applied + 1} to ${p.wanted}`);
    if (!pending.length) say('The schema is up to date.');
    if (fresh)
      say(yes ? `Set up remote storage for ${dataDir}.` : 'This would set up remote storage.');
    if (!yes && (pending.length || fresh)) say('Dry run: nothing changed. Add --yes to apply.');
    return 0;
  }

  if (rest.length || file.startsWith('--') || !['create', 'restore'].includes(name)) {
    say(usage(o.remote));
    return 2;
  }
  const dataDir = dataDirOf(env);
  // SQLite's temporary files belong on disk. A container's /tmp is memory.
  if (name === 'restore' || existsSync(dataDir))
    mkdirSync(join(dataDir, WORK_DIR), { recursive: true });
  if (!o.env) process.env.SQLITE_TMPDIR ??= join(dataDir, WORK_DIR);

  if (name === 'create') {
    const r = remote();
    if (file === '-') {
      if (process.stdout.isTTY) throw new Error('Name a file or redirect the output');
      say(`Wrote ${describe(await createBackup(dataDir, process.stdout, r))}`);
      return 0;
    }
    const part = `${file}.part`;
    try {
      const m = await createBackup(
        dataDir,
        createWriteStream(part, { mode: 0o600, flush: true }),
        r,
      );
      await rename(part, file);
      say(`Wrote ${describe(m)} to ${file}`);
    } finally {
      await rm(part, { force: true });
    }
    return 0;
  }

  if (file === '-' && process.stdin.isTTY) throw new Error('Name a file or pipe in a backup');
  const input = file === '-' ? process.stdin : createReadStream(file);
  let into = dataDir;
  const m = await restoreBackup(dataDir, input, yes, () => {
    const r = remote();
    if (r) into = 'remote storage';
    return r;
  });
  say(
    yes
      ? `Restored ${describe(m)} into ${into}`
      : `Verified ${describe(m)}. Dry run: nothing changed. Add --yes to replace ${dataDir}.`,
  );
  return 0;
}
