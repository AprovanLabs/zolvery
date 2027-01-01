// Copies first-party content out of a backup: pnpm export-content <backup.tar.gz> [--yes]
import { run } from './run.mjs';

const { main } = await run('scripts/content/cli.ts');
try {
  await main(process.argv.slice(2));
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
