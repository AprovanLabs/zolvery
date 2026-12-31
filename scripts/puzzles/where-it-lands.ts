// Checks the pairs of Where It Lands in where-it-lands.txt and writes
// games/where-it-lands/prompts.txt. `pnpm puzzles where-it-lands` reports; `--yes` writes.
import { readList, writeBank } from './party/source';

// Each end has to fit beside or above the line on a phone.
writeBank('where-it-lands', readList('scripts/puzzles/where-it-lands.txt'), {
  pairs: true,
  longest: 26,
});
