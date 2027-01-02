// Writes the weekly sets Little Snares ships.
// `pnpm puzzles little-snares` reports; `--yes` writes games/little-snares/weeks.json.
import { writeFileSync } from 'node:fs';
import { SIZE } from '../../games/little-snares/snare';
import type { Week } from '../../games/little-snares/week';
import { pickWeek } from './little-snares';
import { format, seeded, WRITE } from './trivia/wiki';

const WEEKS: [string, string][] = [
  ['Bog Berries', 'mb'],
  ['Tunnels by the Tarn', '~u'],
  ['Bashful Cloister', 'Sa'],
  ['Under the Mire', 'mu'],
  ['Lily Pad Larder', '~b'],
  ['Shy Shortcuts', 'Su'],
  ['Arches in the Marsh', 'ma'],
  ['Timid Appetites', 'Sb'],
  ['Pantry Passages', 'ub'],
  ['Marsh Crossing', 'm~'],
  ['The Old Cloister', 'ua'],
  ['Muddy Manners', 'Sm'],
  ['Bridges and Berries', 'ba'],
  ['Shy by the Shore', 'S~'],
  ['Moat and Gatehouse', '~a'],
];

const TRIES = 24000;

const show = (b: string) =>
  Array.from({ length: SIZE }, (_, r) => b.slice(r * SIZE, r * SIZE + SIZE)).join('\n');

const out: Week[] = [];
const known = new Set<string>();
for (const [name, extras] of WEEKS) {
  const r = await seeded('little-snares', extras);
  const picked = pickWeek(extras, r, TRIES, known);
  if (!picked) throw new Error(`Too few puzzles for ${name}`);
  for (const p of picked)
    console.log(
      `${name} #${p.grade} len ${p.len} uses ${p.used} of ${p.of}\n${show(p.puzzle.slice(0, 36))}`,
    );
  out.push({ name, extras, puzzles: picked.map((p) => p.puzzle) });
}
const file = 'games/little-snares/weeks.json';
if (WRITE) {
  writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);
  format(file);
  console.log(`Wrote ${file}`);
} else console.log(`Dry run. Add --yes to write ${file}`);
