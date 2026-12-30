// Screens display names before other players see them. Reports cover what this misses.
import { cleanName, nameProblem } from 'zolvery/platform';

// Refused anywhere in a name. Only words that rarely sit inside innocent ones.
const ANYWHERE = [
  'fuck',
  'nigger',
  'nigga',
  'faggot',
  'hitler',
  'bitch',
  'whore',
  'pedophile',
  'paedophile',
  'rapist',
  'asshole',
  'dickhead',
  'cocksuck',
  'motherf',
  'jerkoff',
  'blowjob',
  'handjob',
  'killyourself',
  'childporn',
  'siegheil',
  'wetback',
  'tranny',
  'pornhub',
  'onlyfans',
];
// Refused as a whole word.
const WORDS = new Set([
  'cock',
  'cum',
  'cunt',
  'cunts',
  'dildo',
  'fag',
  'fags',
  'fuk',
  'fck',
  'kike',
  'kikes',
  'kkk',
  'kys',
  'nazi',
  'nazis',
  'nude',
  'nudes',
  'paki',
  'penis',
  'porn',
  'porno',
  'pussy',
  'rape',
  'raped',
  'retard',
  'retarded',
  'sex',
  'shit',
  'shits',
  'shitty',
  'slut',
  'sluts',
  'spic',
  'twat',
  'wank',
  'wanker',
]);
// Innocent names that contain a refused word.
const FINE = /snigger|niggard|therapist/g;

const LOOKALIKE: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '8': 'b',
  а: 'a',
  е: 'e',
  о: 'o',
  р: 'p',
  с: 'c',
  у: 'y',
  х: 'x',
  і: 'i',
  к: 'k',
  ο: 'o',
  α: 'a',
  ι: 'i',
};

const fold = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/./gu, (c) => LOOKALIKE[c] ?? c);
const squeeze = (s: string) => s.replace(/(.)\1{2,}/g, '$1');

function offensive(name: string) {
  const lower = name.toLowerCase();
  // Digits after a word, as in "sam1985", aren't letters in disguise.
  const words = lower
    .split(/[\s._'-]+/)
    .filter(Boolean)
    .map((w) => fold(/\p{L}/u.test(w) ? w.replace(/(?<=\p{L})\d{2,}$/u, '') : w));
  // "f u c k" reads as one word.
  const joined: string[] = [];
  let run = '';
  for (const w of [...words, '']) {
    if (w.length === 1) {
      run += w;
      continue;
    }
    if (run.length > 1) joined.push(run);
    run = '';
    if (w) joined.push(w);
  }
  const whole = joined.join('').replace(FINE, ' ');
  if ([whole, squeeze(whole)].some((w) => ANYWHERE.some((bad) => w.includes(bad)))) return true;
  return [...joined, whole].some((w) => WORDS.has(w) || WORDS.has(squeeze(w)));
}

/** Why the server won't accept a display name, or null when it will. */
export function refuseName(raw: unknown): string | null {
  const problem = nameProblem(raw);
  if (problem) return problem;
  const name = cleanName(raw as string);
  if (/(https?|www)\b|\.(com|net|org|io|gg|xyz|ru|ly|co|info|biz|app|link|site|shop)\b/i.test(name))
    return "Names can't contain links";
  if (/\d{7,}/.test(name.replace(/[\s._-]/g, ''))) return "Names can't contain phone numbers";
  if (offensive(name)) return 'Choose a different name';
  return null;
}
