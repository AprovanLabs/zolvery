import { createReadStream, createWriteStream, existsSync, mkdirSync } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { dataDirOf } from '../apps/server/src/core/config';
import { WORK_DIR } from '../apps/server/src/core/store';
import { createBackup, type Manifest, restoreBackup } from './backup';

const USAGE = `Usage:
  zolvery-backup create [file]          Write a backup of DATA_DIR (default: stdout)
  zolvery-backup restore [file] --yes   Replace DATA_DIR with a backup (default: stdin)
Without --yes, restore only verifies the backup.`;

const describe = (m: Manifest) =>
  `backup from ${m.created} with ${Object.keys(m.files).length - 1} stored files`;
const say = (s: string) => console.error(s);

async function main(args: string[]) {
  const yes = args.includes('--yes');
  const [command, file = '-', ...rest] = args.filter((a) => a !== '--yes');
  if (rest.length || file.startsWith('--') || !['create', 'restore'].includes(command)) {
    say(USAGE);
    process.exit(2);
  }
  const dataDir = dataDirOf(process.env);
  // SQLite's temporary files belong on disk. A container's /tmp is memory.
  if (command === 'restore' || existsSync(dataDir))
    mkdirSync(join(dataDir, WORK_DIR), { recursive: true });
  process.env.SQLITE_TMPDIR ??= join(dataDir, WORK_DIR);

  if (command === 'create') {
    if (file === '-') {
      if (process.stdout.isTTY) throw new Error('Name a file or redirect the output');
      say(`Wrote ${describe(await createBackup(dataDir, process.stdout))}`);
      return;
    }
    const part = `${file}.part`;
    try {
      const m = await createBackup(dataDir, createWriteStream(part, { mode: 0o600, flush: true }));
      await rename(part, file);
      say(`Wrote ${describe(m)} to ${file}`);
    } finally {
      await rm(part, { force: true });
    }
    return;
  }

  if (file === '-' && process.stdin.isTTY) throw new Error('Name a file or pipe in a backup');
  const input = file === '-' ? process.stdin : createReadStream(file);
  const m = await restoreBackup(dataDir, input, yes);
  say(
    yes
      ? `Restored ${describe(m)} into ${dataDir}`
      : `Verified ${describe(m)}. Dry run: nothing changed. Add --yes to replace ${dataDir}.`,
  );
}

main(process.argv.slice(2)).catch((e) => {
  say(`zolvery-backup: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
