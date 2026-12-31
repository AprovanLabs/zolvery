// Builds the prompts of Watch Me Draw from watch-me-draw.txt and a pick of the
// shared party list, and writes games/watch-me-draw/prompts.txt.
// `pnpm puzzles watch-me-draw` reports; `--yes` writes.
import type { PromptEntry } from '../../packages/kit/src/play/party';
import { partyDecks, readList, writeBank } from './party/source';

const LONGEST = 32;
const FEWEST = 40;

/** Shared prompts that add something new to each deck, by level. */
const SHARED: Record<string, Record<number, string>> = {
  animals: {
    2: 'Fox; Polar bear; Llama; Chameleon; Dolphin; Reindeer; Narwhal; Squid; Stingray; Stegosaurus',
    3: 'Platypus; Axolotl; Anglerfish; Electric eel; Sea urchin; Stick insect',
  },
  food: {
    1: 'Popsicle; Sausage',
    2: 'Burrito; Bagel; Corn dog; Sundae; Snow cone; Jelly bean; Lemonade; Root beer float',
  },
  home: {
    1: 'Skirt; Shorts',
    2: 'Remote control; Screwdriver; Saw; Blender; Kettle; Chopsticks; Oven mitt; Apron; Salt shaker; Thermometer; Telephone; Rake; Shovel; Fish tank; Overalls; Tutu; Flip-flops; Suspenders; Eye patch; Handbag',
    3: 'Colander; Lava lamp; Sewing machine; Ice cube tray; Feather duster; Radiator',
  },
  nature: {
    3: 'Galaxy; Peninsula',
  },
  travel: {
    2: 'Flying carpet; Cement mixer',
    3: 'Hovercraft; Zip line; Snowplow; Moving walkway',
  },
  people: {
    1: 'Swimming; Fishing; Paper airplane; Maze',
    2: 'Dentist; Referee; Cheerleader; Lumberjack; Beekeeper; Plumber; Mime; Knight; Badminton; Sumo; Fencing; Arm wrestling; Pole vault; Bungee jumping; Spinning top; Dollhouse; Merry-go-round; Trampoline; Balloon animal; Sock puppet; Claw machine; Slipping on a banana peel; Balancing a book on your head; Walking the plank',
  },
};

const shared = new Set(
  partyDecks({ use: 'draw' }).flatMap((d) => d.prompts.map((p) => String(p).toLowerCase())),
);

/** Prompts that differ only in articles, plurals, or punctuation share a key. */
const keyOf = (p: string) =>
  p
    .toLowerCase()
    .replace(/^(the|a|an) /, '')
    .replace(/[^a-z]/g, '')
    .replace(/(es|s)$/, '');

const seen = new Map<string, string>();
const problems: string[] = [];
const totals = [0, 0, 0];
let borrowed = 0;

const decks = readList('scripts/puzzles/watch-me-draw.txt');
for (const d of decks) {
  const list = d.prompts as PromptEntry[];
  for (const [level, names] of Object.entries(SHARED[d.id] ?? {}))
    for (const text of names.split('; ')) {
      if (!shared.has(text.toLowerCase())) problems.push(`${text} is not a shared drawing prompt`);
      list.push({ text, level: Number(level) });
      borrowed++;
    }
  list.sort((a, b) => a.level! - b.level!);
  for (const level of [1, 2, 3]) {
    const n = list.filter((p) => p.level === level).length;
    totals[level - 1] += n;
    if (n < FEWEST) problems.push(`${d.id} level ${level}: only ${n} prompts`);
  }
  for (const { text, level } of list) {
    const say = (why: string) => problems.push(`${d.id}: ${text} — ${why}`);
    if (![1, 2, 3].includes(level!)) say('unknown level');
    // Players may not draw letters or numbers.
    if (!/^[A-Z][A-Za-z' -]*[a-z']$/.test(text) || text.includes('  ')) say('odd characters');
    const k = keyOf(text);
    if (seen.has(k)) say(`repeats ${seen.get(k)}`);
    seen.set(k, text);
  }
}
console.log(`${totals.join(' / ')} easy / medium / hard, ${borrowed} from the shared list`);
if (problems.length) {
  console.log(problems.join('\n'));
  process.exit(1);
}
writeBank('watch-me-draw', decks, { longest: LONGEST });
