// Checks the hand-written word pairs in stray-word.txt and writes
// games/stray-word/prompts.txt. `pnpm puzzles stray-word` reports; `--yes` writes.
import { readList, writeBank } from './party/source';

writeBank('stray-word', readList('scripts/puzzles/stray-word.txt'), {
  pairs: true,
  longest: 20,
  allow: [],
});
