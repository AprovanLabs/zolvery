// Hand-written scenes for Doodles Astray. `pnpm puzzles doodles-astray --yes` writes the bank.
import { readList, writeBank } from './party/source';

writeBank('doodles-astray', readList('scripts/puzzles/doodles-astray.txt'), { longest: 48 });
