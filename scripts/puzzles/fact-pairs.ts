// Deals Fact Pairs games from the reviewed pairs in trivia/pairs.txt and the
// facts in trivia/facts.ts. Each game has three topics from different
// categories, and pairs rest before they come back.
// `pnpm puzzles fact-pairs` reports what it would write; `--yes` writes it.
import type { Random } from 'zolvery';
import { type Round, readRounds, SIZE } from '../../games/fact-pairs/pairs';
import { typedKey } from '../../packages/kit/src/play/typed';
import { type Country, countries, elements, states } from './trivia/facts';
import { type Pair, readPairs, type Topic } from './trivia/pairs';
import { emit, seed } from './trivia/source';

const GAMES = 240;

/** Whether one side gives the other away by sharing a word or its start. */
function gives(a: string, b: string) {
  const words = (s: string) =>
    s
      .split(/[\s,.'’-]+/)
      .map(typedKey)
      .filter((w) => w.length >= 4);
  const x = words(a);
  const y = words(b);
  return x.some((p) => y.some((q) => p.slice(0, 4) === q.slice(0, 4)));
}

const SPLIT = new Set([
  'BOL',
  'ZAF',
  'LKA',
  'SWZ',
  'YEM',
  'ISR',
  'CIV',
  'TZA',
  'BEN',
  'NLD',
  'GNQ',
  'BDI',
  'IDN',
  'MYS',
  'NRU',
  'DZA',
]);
const capitals = (id: string, title: string, keep: (c: Country) => boolean): Topic => ({
  id,
  category: 'geo',
  title,
  sides: ['Country', 'Capital'],
  pairs: countries
    .filter((c) => keep(c) && !SPLIT.has(c.id) && !gives(c.name, c.capital))
    .map((c) => ({ a: c.name, b: c.capital })),
});

const NICKNAMES = `AL:Yellowhammer State;AK:Last Frontier;AZ:Grand Canyon State;AR:Natural State;CA:Golden State;CO:Centennial State;CT:Constitution State;DE:First State;FL:Sunshine State;GA:Peach State;HI:Aloha State;ID:Gem State;IL:Prairie State;IN:Hoosier State;IA:Hawkeye State;KS:Sunflower State;KY:Bluegrass State;LA:Pelican State;ME:Pine Tree State;MD:Old Line State;MA:Bay State;MI:Great Lakes State;MN:Land of 10,000 Lakes;MS:Magnolia State;MO:Show-Me State;MT:Treasure State;NE:Cornhusker State;NV:Silver State;NH:Granite State;NJ:Garden State;NM:Land of Enchantment;NY:Empire State;NC:Tar Heel State;ND:Peace Garden State;OH:Buckeye State;OK:Sooner State;OR:Beaver State;PA:Keystone State;RI:Ocean State;SC:Palmetto State;SD:Mount Rushmore State;TN:Volunteer State;TX:Lone Star State;UT:Beehive State;VT:Green Mountain State;VA:Old Dominion;WA:Evergreen State;WV:Mountain State;WI:Badger State;WY:Equality State`;

const derived: Topic[] = [
  capitals('capitals', 'Countries and their capitals', (c) => c.fame === 3),
  capitals('europe', 'European capitals', (c) => c.continent === 'Europe' && c.fame >= 2),
  capitals('asia', 'Asian capitals', (c) => c.continent === 'Asia' && c.fame >= 2),
  capitals('africa', 'African capitals', (c) => c.continent === 'Africa' && c.fame >= 2),
  capitals(
    'americas',
    'Capitals of the Americas',
    (c) => /America/.test(c.continent) && c.fame >= 2,
  ),
  {
    id: 'states',
    category: 'geo',
    title: 'US states and their capitals',
    sides: ['State', 'Capital'],
    pairs: states
      .filter((s) => !gives(s.name, s.capital))
      .map((s) => ({ a: s.name, b: s.capital })),
  },
  {
    id: 'nicknames',
    category: 'geo',
    title: 'US states and their nicknames',
    sides: ['State', 'Nickname'],
    pairs: NICKNAMES.split(';').map((x) => {
      const [id, b] = x.split(':');
      return { a: states.find((s) => s.id === id)!.name, b };
    }),
  },
  {
    id: 'symbols',
    category: 'science',
    title: 'Elements and their symbols',
    sides: ['Element', 'Symbol'],
    // Mostly the symbols that don't simply start the name.
    pairs: elements
      .filter((e) => e.fame >= 2 && !e.name.toLowerCase().startsWith(e.symbol.toLowerCase()))
      .map((e) => ({ a: e.name, b: e.symbol })),
  },
];

const topics = [...readPairs(), ...derived];
for (const t of topics)
  if (t.category === 'world' || ['words', 'habitat', 'leaders'].includes(t.id))
    t.pairs = t.pairs.filter((p) => !gives(p.a, p.b));

interface Deck {
  t: Topic;
  used: Map<Pair, number>;
  last: number;
  plays: number;
}
const decks: Deck[] = topics.map((t) => ({ t, used: new Map(), last: -99, plays: 0 }));
const family = (t: Topic) => (t.category === 'geo' ? 'world' : t.category);
const room = (t: Topic) => new Set(t.pairs.map((p) => p.group ?? p.b)).size;

function deal(d: Deck, random: Random, day: number): Round {
  const order = random
    .shuffle(d.t.pairs)
    .sort((a, b) => (d.used.get(a) ?? -1) - (d.used.get(b) ?? -1));
  const pick: Pair[] = [];
  for (const p of order) {
    if (pick.some((q) => q.b === p.b || (p.group && q.group === p.group))) continue;
    if (d.t.id === 'events' && pick.some((q) => Math.abs(Number(q.b) - Number(p.b)) < 4)) continue;
    pick.push(p);
    if (pick.length === SIZE) break;
  }
  if (pick.length < SIZE) throw new Error(`${d.t.id} is too small`);
  for (const p of pick) d.used.set(p, day);
  d.last = day;
  d.plays++;
  return { title: d.t.title, sides: d.t.sides, pairs: pick.map((p) => [p.a, p.b]) };
}

const random = await seed('fact-pairs');
const files: Record<string, Round[]> = {};
for (let day = 0; day < GAMES; day++) {
  // Larger topics come up more often.
  const ranked = decks
    .filter((d) => day - d.last > 5)
    .map((d) => ({ d, w: (d.plays + random.next()) / Math.sqrt(room(d.t)) }))
    .sort((a, b) => a.w - b.w)
    .map((x) => x.d);
  const chosen: Deck[] = [];
  for (const d of ranked) {
    if (chosen.some((c) => family(c.t) === family(d.t))) continue;
    chosen.push(d);
    if (chosen.length === 3) break;
  }
  const rounds = readRounds(random.shuffle(chosen).map((d) => deal(d, random, day)));
  files[String(day).padStart(3, '0')] = rounds;
}
console.log(`${topics.length} topics, ${topics.reduce((n, t) => n + t.pairs.length, 0)} pairs`);
console.log(decks.map((d) => `${d.t.id}:${d.plays}`).join(' '));
console.log(JSON.stringify(files['000']));
emit('fact-pairs', files);
