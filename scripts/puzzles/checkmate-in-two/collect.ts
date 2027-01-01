// Refreshes positions.txt from the Lichess puzzle database (CC0).
// pnpm puzzles checkmate-in-two --collect [--file <lichess_db_puzzle.csv.zst>] [--yes]
// Only the start of the 300 MB file is read. The database grows, so a new
// run may pick other positions.
import { createReadStream, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { createZstdDecompress } from 'node:zlib';
import { chessPosition, type Strength } from 'zolvery';
import { readPuzzle } from '../../../games/checkmate-in-two/rules';
import { type Candidate, fair, RATINGS, SOURCE, same, writeCandidate } from './make';

const URL = 'https://database.lichess.org/lichess_db_puzzle.csv.zst';
const BYTES = 64 * 1024 * 1024;
const EACH = 1000;
const LEVELS = Object.keys(RATINGS) as Strength[];

async function open(): Promise<Readable> {
  const at = process.argv.indexOf('--file');
  if (at > 0) return createReadStream(process.argv[at + 1], { end: BYTES - 1 });
  const res = await fetch(URL, { headers: { range: `bytes=0-${BYTES - 1}` } });
  if (!res.ok || !res.body) throw new Error(`${URL}: ${res.status}`);
  return Readable.fromWeb(res.body as any);
}

const text = createZstdDecompress();
const lines = createInterface({ input: (await open()).pipe(text) });

const found: Record<Strength, { c: Candidate; score: number; game: string }[]> = {
  easy: [],
  medium: [],
  hard: [],
};
const take = (row: string) => {
  if (!row.includes('mateIn2')) return;
  const f = row.split(',');
  if (f.length < 10) return;
  const [rating, spread, liked, plays] = f.slice(3, 7).map(Number);
  if (spread > 90 || liked < 90 || plays < 1000) return;
  const level = LEVELS.find((l) => rating >= RATINGS[l][0] && rating <= RATINGS[l][1]);
  if (!level) return;
  const [lead, ...line] = f[2].split(' ');
  const pos = chessPosition(f[1]);
  if (line.length !== 3 || !pos.play(lead)) return;
  const pieces = f[1].split(' ')[0].replace(/[^a-z]/gi, '').length;
  if (pieces > 26) return;
  const puzzle = readPuzzle(`${pos.fen().split(' ').slice(0, 4).join(' ')} ${lead}`);
  const game = f[8].split('#')[0].replace('/black', '');
  found[level].push({ c: { rating, puzzle, line }, score: liked * 100_000 + plays, game });
};
try {
  for await (const row of lines) take(row);
} catch (e) {
  // The range ends mid-stream.
  if ((e as { code?: string }).code !== 'Z_BUF_ERROR') throw e;
}

const out = ['# Positions from the Lichess puzzle database (CC0), https://database.lichess.org'];
const seen = new Set<string>();
for (const level of LEVELS) {
  const kept: Candidate[] = [];
  for (const { c, game } of found[level].sort((a, b) => b.score - a.score)) {
    if (kept.length >= EACH) break;
    const key = same(c.puzzle.fen);
    if (seen.has(key) || seen.has(game) || !fair(c)) continue;
    seen.add(key).add(game);
    kept.push(c);
  }
  console.log(`${level}: kept ${kept.length} of ${found[level].length}`);
  out.push(...kept.sort((a, b) => a.rating - b.rating).map(writeCandidate));
}
if (process.argv.includes('--yes')) {
  writeFileSync(SOURCE, `${out.join('\n')}\n`);
  console.log(`Wrote ${SOURCE}`);
} else console.log(`Dry run. Add --yes to write ${SOURCE}`);
