// Packs the pictures in nonogram.txt into games/nonogram/puzzles.txt. Squares
// of 8 are easy, 10 medium, and 12 hard. Every picture must fall to line logic.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chance, deriveSeed } from 'zolvery/runtime';
import { pack, read, SHADE, solve } from '../../games/nonogram/picture';

const groups = new Map<number, string[]>([
  [8, []],
  [10, []],
  [12, []],
]);
const seen = new Set<string>();
for (const line of readFileSync('scripts/puzzles/nonogram.txt', 'utf8').trim().split('\n')) {
  const p = read(line);
  const body = line.slice(line.indexOf('|') + 1);
  const cells = [...body.replaceAll('/', '')].map((ch) => (ch === '#' ? SHADE : 0));
  const answer = solve(p);
  if (!answer || answer.join() !== cells.join()) throw new Error(`${p.title} needs guessing`);
  if (seen.has(body) || seen.has(p.title)) throw new Error(`${p.title} appears twice`);
  seen.add(body).add(p.title);
  const group = groups.get(p.size);
  if (!group) throw new Error(`${p.title} has an odd size`);
  group.push(pack(p.size, cells, p.title));
}
const random = chance(await deriveSeed('zolvery-puzzles', 'nonogram'));
const out = [...groups.values()].map((g) => random.shuffle(g).join('\n'));
console.log([...groups].map(([n, g]) => `${n} by ${n}: ${g.length}`).join(', '));
const file = resolve('games/nonogram/puzzles.txt');
if (process.argv.includes('--yes')) {
  writeFileSync(file, `${out.join('\n\n')}\n`);
  console.log(`Wrote ${file}`);
} else console.log(`Dry run. Add --yes to write ${file}`);
