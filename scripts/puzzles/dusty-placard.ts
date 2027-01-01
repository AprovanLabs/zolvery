// Draws the objects of Dusty Placard and writes one data file for each.
// `pnpm puzzles dusty-placard` checks them; `--yes` writes.
import { dayNumber, sameWord } from 'zolvery';
import { checkEntry } from 'zolvery/runtime';
import { type Exhibit, giveaway, readExhibit } from '../../games/dusty-placard/label';
import { exhibit } from './dusty-placard/draw';
import { type Source, sources } from './dusty-placard/source';
import { dayKey, seeded, writeData } from './trivia/wiki';

/** The opening run, from `OPENING` on. */
const OPENING = '2027-01-01';
const FIRST = [
  'Stapler',
  'Rubber duck',
  'Toaster',
  'Traffic cone',
  'Rotary phone',
  'Plunger',
  'Whisk',
  'Horseshoe magnet',
  'Necktie',
  'Cassette tape',
  'Colander',
  'Yo-yo',
];

const all = sources();
const problems: string[] = [];
const made = new Map<Source, Exhibit>();
const seen: string[] = [];
for (const s of all) {
  const say = (why: string) => problems.push(`${s.file}: ${s.name}: ${why}`);
  try {
    const e = readExhibit({
      name: s.name,
      also: s.also,
      scene: exhibit(s.name, s.art),
      examples: s.examples,
    });
    checkEntry({ title: e.name, scene: e.scene });
    if (JSON.stringify(e.scene).length > 4000) say('scene is over 4,000 characters');
    if (e.examples.length < 9) say('needs nine examples');
    for (const x of e.examples) {
      const told = giveaway(x, e.name, e.also);
      if (told) say(`"${x}" says ${told}`);
      if (seen.includes(x)) say(`"${x}" is used twice`);
      seen.push(x);
    }
    if ([...made.keys()].some((o) => sameWord(o.name, s.name))) say('appears twice');
    made.set(s, e);
  } catch (err) {
    say((err as Error).message);
  }
}
const lead = FIRST.map((n) => {
  const s = all.find((o) => o.name === n);
  if (!s) problems.push(`No object named ${n}`);
  return s!;
});
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}

// Mix the rest so that neighbors rarely come from the same room.
const random = await seeded('dusty-placard');
const rest = random.shuffle(all.filter((s) => !lead.includes(s)));
const order = [...lead];
while (rest.length) {
  const left = (f: string) => rest.filter((s) => s.file === f).length;
  const prev = order[order.length - 1].file;
  const pool = rest.filter((s) => s.file !== prev);
  const pick = (pool.length ? pool : rest).reduce((a, b) => (left(b.file) > left(a.file) ? b : a));
  order.push(pick);
  rest.splice(rest.indexOf(pick), 1);
}

const start = dayNumber(OPENING);
const files: Record<string, Exhibit> = {};
order.forEach((s, i) => {
  files[dayKey((start + i) % order.length)] = made.get(s)!;
});
writeData('dusty-placard', files);
