// Generates the puzzle bank of one game: pnpm puzzles <slug> [--yes]
import { existsSync } from 'node:fs';
import { run } from './run.mjs';

const slug = process.argv[2] ?? '';
const entry = `scripts/puzzles/${slug}.ts`;
if (!/^[a-z0-9-]+$/.test(slug) || slug === 'bank' || slug === 'sources' || !existsSync(entry)) {
  console.error('Usage: pnpm puzzles <slug> [--yes] [--count N]');
  process.exit(1);
}
await run(entry);
