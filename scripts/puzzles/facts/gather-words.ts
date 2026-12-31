// Gathers new secret words for Close in Meaning from facts/words.txt.
import { indexOf, type Puzzle } from '../../../games/close-in-meaning/meaning';
import type { Fact } from './bank';
import { excluded } from './exclude';
import {
  builtIn,
  candidates,
  encode,
  gradeBy,
  hintsFor,
  kin,
  loadWords,
  nearOf,
  shared,
  topOf,
  wordFact,
} from './words';

/** Two secrets are too alike when they share this many of their nearest 40 words. */
const ALIKE = 20;
/** Or when one is among the other's nearest few. */
const CLOSEST = 3;
/** How far to look for a shared meaning before treating look-alike spellings as kin. */
const KIN = 200;

/** Words never offered as hints. */
const UNFIT = new Set(
  'kill murder dead death deadly die fatal lethal grave tomb burial bury funeral coffin casket morgue obituary mourn demise casualty bomb missile grenade explosive dynamite torpedo artillery munitions ballistic bullet gun rifle pistol firearm ammunition weapon weaponry armament cannon beer wine vodka whiskey liquor alcohol bourbon rum gin champagne cocktail ale sherry drug casino gamble poker bet nicotine cancer tumor leukemia hepatitis cholera malaria tuberculosis polio smallpox influenza plague diarrhea chemotherapy schizophrenia insanity trauma traumatic slave slavery ghetto handicap overweight fat crazy mad savage dictator dictatorship war warfare battle combat hostilities invasion manhunt blood wound injury pregnant pregnancy embryonic estrogen hormone babe ecstasy escort ransom hostage fugitive bribe bribery extortion abduction radioactive plutonium uranium asbestos demon devil evil apocalypse prison jail inmate convict criminal crime theft robbery burglary violence violent brutal cruelty famine starvation malnutrition poverty homeless refugee'.split(
    ' ',
  ),
);
const unfit = (w: string) => UNFIT.has(w) || excluded(w);

interface Secret {
  word: string;
  at: number;
  near: number[];
  top: Set<number>;
}
const secret = (word: string, near: number[]): Secret => ({
  word,
  at: indexOf(word),
  near,
  top: topOf(near),
});

function alike(a: Secret, b: Secret) {
  const n = shared(a.near, b.top);
  if (n >= ALIKE) return true;
  if (a.near.slice(0, CLOSEST).includes(b.at) || b.near.slice(0, CLOSEST).includes(a.at))
    return true;
  // "House" and "lighthouse" are kin. "Rope" and "metropolis" only look alike.
  return kin(a.word, b.word) && (n >= 3 || a.near.includes(b.at) || b.near.includes(a.at));
}

/** Puzzles for candidates unlike every built-in secret and each other. */
export async function gatherWords(day: string): Promise<Fact[]> {
  const { vocab, index, nearest, rank } = await loadWords();
  if (vocab.some((w, i) => indexOf(w) !== i))
    throw new Error('The vocabulary changed. Run `pnpm puzzles close-in-meaning --yes` first.');
  const taken = builtIn().map((p: Puzzle) => secret(p.word, nearOf(p, KIN)));
  const list = candidates();
  const out: Fact[] = [];
  for (const [w, group] of list) {
    if (!index.has(w)) {
      console.log(`${w}: not in the vocabulary`);
      continue;
    }
    if (unfit(w)) {
      console.log(`${w}: unfit`);
      continue;
    }
    const near = nearest(w);
    const s = secret(w, near.slice(0, KIN));
    const twin = taken.find((t) => t.word === w || alike(s, t));
    if (twin) {
      console.log(`${w}: too like ${twin.word}`);
      continue;
    }
    taken.push(s);
    out.push(
      wordFact(encode(w, near, hintsFor(w, near, vocab, unfit)), group, day, { rank: rank(w) }),
    );
  }
  console.log(`words: ${out.length} of ${list.length}`);
  // Lower ranks are more common.
  return gradeBy(out, (f) => -rank(f.subject));
}
