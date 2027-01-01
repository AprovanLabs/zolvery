// Generates the puzzle bank of one game: pnpm puzzles <slug> [--yes]
// `--supply` tries its generator as the server runs it.
import { existsSync } from 'node:fs';
import { run } from './run.mjs';

const slug = process.argv[2] ?? '';
const entry = `scripts/puzzles/${slug}.ts`;
if (
  !/^[a-z0-9-]+$/.test(slug) ||
  slug === 'bank' ||
  slug === 'sources' ||
  slug === 'seed' ||
  slug.endsWith('-offline') ||
  !existsSync(entry)
) {
  console.error('Usage: pnpm puzzles <slug> [--yes] [--count N] [--supply]');
  process.exit(1);
}
// Generators the server runs keep their offline work in a file of its own.
const offline = `scripts/puzzles/${slug}-offline.ts`;
if (process.argv.includes('--supply')) await run('scripts/try-supply.ts');
else await run(existsSync(offline) ? offline : entry);
