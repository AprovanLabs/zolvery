// Builds a word list for a new word game from the lists other games ship.
// The result suits `tieredWords`: common words first, then rarer ones.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { wordList } from '../../packages/kit/src/play/words';

const read = (path: string) => readFileSync(`games/${path}`, 'utf8');
const split = (text: string) => text.split(/\s+/).filter(Boolean);

function unpack(text: string, shortest: number): string[] {
  const list = wordList(text, shortest);
  const out: string[] = [];
  for (let n = list.shortest; n && n <= list.longest; n++) out.push(...list.all(n));
  return out;
}

const firstLines = (text: string, n: number) => text.split('\n').slice(0, n).join('\n');

// Everyday words the main list leaves out.
const ALSO = split(`
tens twos threes fours fives sixes sevens eights nines elevens twelves firsts thirds fourths
fifths sixths eighths ninths tenths sixth sixteen sixties farther insofar widget widgets uploads
dialog intro intros smiley smileys nanobot flytrap wonky wonkier fondly
`);

// Fine to play, poor for a computer player to choose.
const GRIM = split(`
agony grief mourn widow cigar fatty creep freak brute wimpy punk toxic thief steal stole shot
stab kill kills killed dead death die dies died dying gun guns bomb drunk drug drugs hell
riot raid loot bribe fraud theft weapon weapons poison corpse bleed blood wound
`);

// Too bookish for a computer player to choose.
const BOOKISH = split(`
craven macron foible proviso tenable paragon emanate decorum revelry hearten subsist profuse
mooring tocsin wane hew wan vie wry ply ohm yew gnu eon din ebb erst anon abet aver cavil
`);

// Everyday short words the common lists leave out.
const SHORT = split(`
ads aha app axe aye baa bot doe emu flu foe gut imp keg meh mid mob mug mum nag nil nun oaf
oat pug rap ref rep rot sis sob soy tad ugh ups wee woe yep yum
`);

/** Likely inflections of a base word. */
function forms(w: string): string[] {
  const out = [`${w}s`, `${w}es`, `${w}ed`, `${w}d`, `${w}ing`, `${w}er`, `${w}r`, `${w}ly`];
  if (w.endsWith('e')) out.push(`${w.slice(0, -1)}ing`);
  if (/[^aeiou]y$/.test(w)) out.push(`${w.slice(0, -1)}ies`, `${w.slice(0, -1)}ied`);
  if (w.length <= 4 && /[^aeiou][aeiou][bdgmnprt]$/.test(w))
    out.push(`${w}${w.at(-1)}ed`, `${w}${w.at(-1)}ing`);
  return out;
}

export interface WordListOptions {
  /** Defaults to 3, the shortest the sources hold. */
  shortest?: number;
  /** Defaults to 7, the longest the sources hold. */
  longest?: number;
  /** The letters the game deals. Words needing others are left out. */
  letters?: string;
  /** More words to leave out. */
  drop?: readonly string[];
  /** The longest rarer word kept. Defaults to `longest`. */
  rarest?: number;
}

/** Words of the repository's lists, split into common and rare. */
export function gatherWords(o: WordListOptions = {}) {
  const shortest = o.shortest ?? 3;
  const longest = o.longest ?? 7;
  if (shortest < 3 || longest > 7 || shortest > longest)
    throw new Error('The word lists hold words of 3 to 7 letters');
  const drop = new Set(o.drop ?? []);
  const fits = (w: string) =>
    w.length >= shortest &&
    w.length <= longest &&
    !drop.has(w) &&
    (!o.letters || [...w].every((l) => o.letters!.includes(l)));
  const all = new Set([...unpack(read('anagrams/words.txt'), 3), ...ALSO].filter(fits));
  const grim = new Set([...GRIM, ...BOOKISH].flatMap((w) => [w, ...forms(w)]));
  const base = [
    ...SHORT,
    ...unpack(firstLines(read('gemcount/words.txt'), 4), 4),
    ...unpack(firstLines(read('word-ladder/words.txt'), 3), 3),
  ];
  // Inflections count when another list vouches for them as familiar.
  const vouched = new Set(split(read('anagrams/sets.txt')));
  const common = new Set(
    [...base, ...base.flatMap(forms).filter((w) => vouched.has(w))].filter(
      (w) => all.has(w) && !grim.has(w),
    ),
  );
  const sorted = [...all].sort();
  return {
    shortest,
    longest,
    common: sorted.filter((w) => common.has(w)),
    rare: sorted.filter((w) => !common.has(w) && w.length <= (o.rarest ?? longest)),
  };
}

/** Packs words one line per length, for `wordList(text, shortest)`. */
export function packWords(words: readonly string[], shortest: number, longest: number): string {
  const sorted = [...new Set(words)].sort();
  let out = '';
  for (let n = shortest; n <= longest; n++)
    out += `${sorted.filter((w) => w.length === n).join('')}\n`;
  return out;
}

/** Where the words come from, and the notice their license asks for. */
export function wordNotice() {
  const notice = read('anagrams/LICENSE.md');
  const source = /generated from the (.*?), using American spellings from sizes up to 50\./.exec(
    notice,
  );
  if (!source) throw new Error('The notice of the source word list changed');
  return { source: source[0], notice: notice.slice(notice.indexOf('Copyright')) };
}

/**
 * Writes `words.txt` and its `LICENSE.md` into `games/<slug>` when given
 * `--yes`. Read the list with `tieredWords(text, shortest, longest - shortest + 1)`.
 * `about` adds a sentence to the notice on any other content of the game.
 */
export function writeWordList(
  slug: string,
  o: WordListOptions & { about?: string; extra?: Record<string, string> } = {},
) {
  const { shortest, longest, common, rare } = gatherWords(o);
  const text = packWords(common, shortest, longest) + packWords(rare, shortest, longest);
  const { source, notice } = wordNotice();
  const license = [
    '# Word list',
    '',
    [
      `\`words.txt\` holds words of ${shortest} to ${longest} letters ${source}`,
      'Abbreviations, names, and offensive entries were removed.',
      o.letters ? 'So were words with letters the game leaves out.' : '',
      `\`pnpm puzzles ${slug}\` builds it from the lists of other games here.`,
      o.about ?? '',
    ]
      .filter(Boolean)
      .join(' '),
    '',
    notice,
  ].join('\n');
  console.log(
    `${common.length} common and ${rare.length} rarer words, ${Math.round(text.length / 1024)} KB`,
  );
  const dir = resolve('games', slug);
  if (!process.argv.includes('--yes')) {
    console.log(`Dry run. Add --yes to write ${dir}/words.txt`);
    return;
  }
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, 'words.txt'), text);
  writeFileSync(resolve(dir, 'LICENSE.md'), license);
  for (const [name, body] of Object.entries(o.extra ?? {})) writeFileSync(resolve(dir, name), body);
  console.log(`Wrote ${dir}/words.txt`);
}
