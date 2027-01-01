// Generates Spellfoot valleys and playtests each with simulated walkers.
// Par counts every accepted word, so no crossing beats it.
import { readFileSync } from 'node:fs';
import { type Strength, wordList } from 'zolvery';
import { dictionary, spell, write } from '../../games/spellfoot/valley';
import { fill } from './bank';
import { type Grade, grow, type Report, stock } from './spellfoot/generate';

// Fine to play, dull or obscure to build a route around.
const DULL = new Set(
  (
    'also been both does done each else even ever from gave gone have here hers into just kept ' +
    'daft dank darn duly fete gawk gild glib hung idly mere musk pant peep ' +
    'knew laid less many more most much must none once only onto ours over paid said same says ' +
    'seen sent some such take than that them then they this thus took upon used very went were ' +
    'what when whom will with your mama papa babe bust hunk moan punk rave dude ' +
    'about above after again being below could doing every going might other ought shall since ' +
    'their there these those under until where which while whose would among ' +
    'amply aptly badly dimly hotly madly newly nobly shyly slyly wryly deify decry remit rebut ' +
    'incur newsy wordy gushy hokey mealy filmy beady caulk frock tilde ethos genus sigma franc ' +
    'shire lathe leach sinew smelt trawl pylon rayon theta tepee privy usurp wreak snafu spiel ' +
    'lover macho fatty dummy adult ardor banal bandy curvy dowdy flout furor gouge leech leggy ' +
    'madam mangy manly mooch piety pious pithy purge seedy slunk snuff sowed spasm spawn stool ' +
    'tacit tenet udder undue wrung ' +
    'across almost always anyone around became become before behalf cannot either ' +
    'enough having indeed itself nobody others rather should though toward unless within ' +
    'acumen adroit aplomb avowal bursar caveat cogent corpus devoid divest ensign entail facile ' +
    'foible forego gaiety garret kipper linker mapper mettle ocular onrush pinion plaice planar ' +
    'pliant rubric scalar succor truism tureen urbane valise bitmap newton ' +
    'alkali ampere annals arable assent behold belfry blithe bootee demure dither flaunt florid ' +
    'gentry hobnob hanker sinewy sluice sundry tinkle'
  ).split(' '),
);

const text = readFileSync('games/spellfoot/words.txt', 'utf8');
const { common } = dictionary(text);
const more = wordList(text.split('\n').slice(3).join('\n'), 4);
const every = (l: typeof common) => [4, 5, 6].flatMap((n) => l.all(n));
const words = stock(every(common), every(more), DULL);

const GRADES: Record<Strength, Grade[]> = {
  easy: [
    {
      par: 3,
      ponds: { inlets: 1, reach: [2, 3], pools: 1, size: [1, 2] },
      lengths: [4, 4, 5],
      exits: 6,
      openings: 4,
      widest: 99,
      slack: [0.4, 1.6],
    },
  ],
  medium: [
    {
      par: 3,
      ponds: { inlets: 2, reach: [2, 3], pools: 1, size: [1, 2] },
      lengths: [4, 5, 5],
      exits: 5,
      openings: 3,
      widest: 8,
      slack: [1, 3],
    },
    {
      par: 4,
      ponds: { inlets: 2, reach: [3, 4], pools: 1, size: [1, 1] },
      lengths: [4, 4, 5],
      exits: 4,
      openings: 3,
      widest: 99,
      slack: [0.6, 3],
    },
  ],
  hard: [
    {
      par: 4,
      ponds: { inlets: 2, reach: [3, 4], pools: 1, size: [1, 2] },
      lengths: [4, 5, 6],
      exits: 4,
      openings: 2,
      widest: 5,
      slack: [1.5, 4],
    },
  ],
};

const used = new Map<string, number>();
const fresh = (w: string) => (used.get(w) ?? 0) < 5;
const seen: Record<Strength, (Report & { par: number })[]> = { easy: [], medium: [], hard: [] };

await fill('spellfoot', {
  make(level, random) {
    const grades = GRADES[level];
    // Every third medium valley takes four words.
    const g = grades[seen[level].length % 3 === 2 ? grades.length - 1 : 0];
    const made = grow(g, words, random, fresh, 2000);
    if (!made) return null;
    for (const p of made.route) {
      const w = spell(made.letters, p);
      used.set(w, (used.get(w) ?? 0) + 1);
    }
    seen[level].push({ ...made.report, par: made.route.length });
    return write(made.letters, made.start, made.route, made.guide);
  },
  same: (p) => p.split(' ')[0],
});

for (const [level, list] of Object.entries(seen)) {
  const avg = (f: (r: Report & { par: number }) => number) =>
    (list.reduce((a, r) => a + f(r), 0) / list.length).toFixed(2);
  console.log(
    `${level}: par ${avg((r) => r.par)}, casual ${avg((r) => r.casual)}, greedy ${avg((r) => r.greedy)}, ` +
      `fewest exits ${avg((r) => r.exits)}, openings ${avg((r) => r.openings)}, stranded ${avg((r) => r.stranded)}`,
  );
}
