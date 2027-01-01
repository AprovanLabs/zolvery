// Screens text that players write for others to see. Reports cover what this misses.

// Refused anywhere in the text. Only words that rarely sit inside innocent ones.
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
// Refused also when written as separate words.
const PHRASES = [
  'motherf',
  'motherfu',
  'asshole',
  'dickhead',
  'cocksuck',
  'jerkoff',
  'blowjob',
  'handjob',
  'killyourself',
  'childporn',
  'siegheil',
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
// Innocent words that contain a refused word.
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

/** Whether text holds a slur or obscenity, also when disguised as "sh1t" or "f u c k". */
export function offensive(name: string): boolean {
  const joined = wordsOf(name);
  const whole = joined.join('').replace(FINE, ' ');
  if ([whole, squeeze(whole)].some((w) => [...ANYWHERE, ...PHRASES].some((bad) => w.includes(bad))))
    return true;
  return [...joined, whole].some((w) => WORDS.has(w) || WORDS.has(squeeze(w)));
}

const has = (w: string, list: readonly string[]) => {
  const t = w.replace(FINE, ' ');
  return [t, squeeze(t)].some((x) => list.some((bad) => x.includes(bad)));
};

/** Like `offensive` for prose, where "who reads" and "mother's finest" are innocent. */
function offensiveProse(text: string): boolean {
  const words = wordsOf(text);
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (WORDS.has(w) || WORDS.has(squeeze(w)) || has(w, ANYWHERE) || has(w, PHRASES)) return true;
    const next = words[i + 1];
    if (next === undefined) continue;
    const pair = w + next;
    // A phrase starts with its first word. "fu ck" is one word cut in two.
    if (PHRASES.some((bad) => bad !== 'motherf' && pair.startsWith(bad))) return true;
    if (w.length <= 3 && next.length <= 3 && ANYWHERE.some((bad) => pair.startsWith(bad)))
      return true;
  }
  return false;
}

function wordsOf(name: string): string[] {
  const lower = name.toLowerCase();
  // Digits after a word, as in "sam1985", aren't letters in disguise.
  const words = lower
    .split(/[^\p{L}\p{M}\p{N}]+/u)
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
  return joined;
}

/** Whether text holds a web address. */
export const hasLink = (text: string): boolean =>
  /(https?|www)\b|\.(com|net|org|io|gg|xyz|ru|ly|co|info|biz|app|link|site|shop)\b/i.test(text);

/** Whether text holds something like a phone number. */
export const hasPhone = (text: string): boolean => /\d{7,}/.test(text.replace(/[\s._()-]/g, ''));

// Also refused in what players write during a game.
const RUDE = new Set(
  'anal anus arse arsehole ass asses bastard bastards boob boobs chink chinks clit coon cocks cumshot dick dicks dyke dykes ejaculate gook hooker incest jizz masturbate masturbation molest negro orgasm orgasms orgy pedo piss pissed prick prostitutes prostitute pussy raping rapes retards scrotum semen sexy sexual shag shitting shite skank spic spunk tits titty titties vagina wanking whores'.split(
    ' ',
  ),
);

/** Whether text written in a game is unfit for other players. */
export function unfit(text: string): boolean {
  if (offensiveProse(text)) return true;
  for (const w of text.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u)) {
    if (!w) continue;
    const f = fold(w);
    if (RUDE.has(f) || RUDE.has(squeeze(f))) return true;
  }
  return false;
}
