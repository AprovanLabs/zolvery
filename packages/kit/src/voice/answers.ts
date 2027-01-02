// Reads answers given in a player's own words: phrases, any number, spans,
// letters, and names from a known list.
import { plainWords } from './words';

const set = (t: string) => new Set(t.trim().split(/\s+/));
const alt = (l: string[]) => `(?:${l.join('|')})`;
const lead = (l: string[]) => new RegExp(`^(?:${alt(l)}(?:[,:]?\\s+))+`, 'i');
const trail = (l: string[]) => new RegExp(`(?:[,]?\\s+${alt(l)})+$`, 'i');

const HEDGE = ['um+', 'uh+', 'er', 'erm', 'hmm+', 'hm', 'oh', 'ah', 'okay', 'ok', 'alright'];
const MEANT = [
  '(?:i|we) (?:think|guess|believe|reckon|suppose|feel like|say|choose|pick|claim)',
  "i'?m (?:thinking|guessing|going with|gonna say|going to say)",
  "i(?:'?ll| will|'?d| would) (?:say|guess|try|go with|go for|take|choose|pick|answer|bet)",
  "let'?s (?:say|try|go with|go for|do)",
  'let me (?:try|guess|say)',
  '(?:my|the) (?:final )?(?:answer|guess)(?: is| would be| will be)',
  'final (?:answer|guess)(?: is)?',
  'go with|how about|what about',
  '(?:could|can|might|would) (?:it|that|this) be|is (?:it|that|this)',
  "(?:it|that|this)(?:'?s| is| was| must be| could be| might be| should be| would be| looks like| has to be| seems like)",
  'maybe|perhaps|probably',
  'try|guess|submit',
];
const AFTER = [
  'please|thanks|thank you|maybe|perhaps|probably|possibly',
  "i think|i guess|i believe|i suppose|i reckon|i hope|i'?d say|i would say|i'?m guessing",
  'or something|is my (?:final )?(?:answer|guess)|final answer',
];
const BEFORE_TEXT = lead([...HEDGE, ...MEANT]);
const AFTER_TEXT = trail(AFTER);

const tidyText = (t: string) =>
  t
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["']+|["']+$/g, '')
    .replace(/[.,!?…;:]+$/, '')
    .trim();

/** Whether `heard` introduces an answer on purpose, as "I think France" does. */
export const meantAnswer = (heard: string) => {
  const t = tidyText(heard);
  const h = t.replace(lead(HEDGE), '');
  return h.replace(BEFORE_TEXT, '') !== h;
};

/** The answer in `heard`, without the words that lead into it. Keeps case and inner punctuation. */
export function spokenText(heard: string): string {
  const t = tidyText(heard);
  const cut = tidyText(t.replace(BEFORE_TEXT, '').replace(AFTER_TEXT, ''));
  // "K I T E" spells one word.
  if (/^(?:[a-z][ .-]){2,}[a-z]$/i.test(cut)) return cut.replace(/[ .-]/g, '');
  return cut || t;
}

/** Dictated writing as said, without hesitations before it. */
export function dictatedText(heard: string): string {
  const t = heard.replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
  const cut = t.replace(/^(?:(?:um+|uh+|erm|hmm+)[,.]?\s+)+/i, '');
  return cut.replace(/[,;:]+$/, '').replace(/(?<!\.)\.$/, '') || t;
}

/** One word said as an answer: "a kite", "K I T E", "light house". */
export function spokenWord(heard: string): string {
  const t = spokenText(heard);
  const w = t.split(/[\s.-]+/).filter(Boolean);
  if (w.length > 1 && w.every((x) => x.length === 1)) return w.join('');
  return t.replace(/^(?:an?|the)\s+(?=\S+$)/i, '');
}

/** What follows one of `leads` at the start of `heard`, or null. */
export function afterLead(heard: string, leads: readonly string[]): string | null {
  const t = tidyText(heard).replace(lead(HEDGE), '');
  const w = t.split(' ');
  for (const l of [...leads].sort((a, b) => b.length - a.length)) {
    const want = plainWords(l);
    if (!want) continue;
    for (let i = 1; i <= w.length; i++) {
      const got = plainWords(w.slice(0, i).join(' '));
      if (got === want) return tidyText(w.slice(i).join(' '));
      if (got.length > want.length) break;
    }
  }
  return null;
}

// Numbers

const ONES =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
    ' ',
  );
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const SCALES: Record<string, number> = {
  thousand: 1e3,
  thousands: 1e3,
  k: 1e3,
  grand: 1e3,
  million: 1e6,
  millions: 1e6,
  mil: 1e6,
  mils: 1e6,
  mm: 1e6,
  billion: 1e9,
  billions: 1e9,
  bil: 1e9,
  bn: 1e9,
  trillion: 1e12,
  trillions: 1e12,
  quadrillion: 1e15,
  quintillion: 1e18,
  sextillion: 1e21,
  septillion: 1e24,
};
const scaleOf = (w: string | undefined) => (w && Object.hasOwn(SCALES, w) ? SCALES[w] : 0);
const DIGIT = /^\d*\.?\d+(e[-+]?\d+)?$/;
const isDigit = (w: string | undefined) => !!w && DIGIT.test(w);
const small = (w: string | undefined) => !!w && (ONES.includes(w) || TENS.includes(w));
const clean = (n: number) => (Number.isInteger(n) ? n : Number(n.toPrecision(12)));

/** Words of something said with numbers, keeping decimal points and signs. */
function tokens(heard: string): string[] {
  let t = heard.toLowerCase().replace(/[’‘]/g, "'").replace(/[−–—]/g, '-');
  while (/\d,\d{3}\b/.test(t)) t = t.replace(/(\d),(\d{3})\b/, '$1$2');
  return t
    .replace(/(\d)\s*[x×*]\s*10\s*\^\s*(-?\d+)/g, '$1e$2')
    .replace(
      /(\d)(k|m|mm|mil|bn|b)\b/g,
      (_, d, s) => `${d} ${s === 'm' ? 'million' : s === 'b' ? 'billion' : s}`,
    )
    .replace(/[$€£¥%]/g, ' ')
    .replace(/(\d)\s*-\s*(?=\d)/g, '$1 to ')
    .replace(/(^|[\s(])-(?=[\d.])/g, '$1minus ')
    .replace(/([a-z])-(?=[a-z])/g, '$1 ')
    .replace(/\s-\s/g, ' to ')
    .replace(/[^\w.' -]+/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/\.+$/, ''))
    .filter(Boolean);
}

interface Num {
  n: number;
  end: number;
  /** The largest scale said with it, such as a million. */
  scale: number;
}

/** A whole number below a thousand, or any run of digits. */
function groupAt(w: string[], i: number): { n: number; end: number } | null {
  if (isDigit(w[i])) {
    let n = Number(w[i]);
    let end = i + 1;
    if (w[end] === 'hundred') {
      n *= 100;
      end++;
    }
    return { n, end };
  }
  let j = i;
  let n = 0;
  let last = '';
  if (w[j] === 'a' && w[j + 1] === 'hundred') {
    n = 100;
    j += 2;
    last = 'hundred';
  }
  for (; j < w.length; j++) {
    const x = w[j];
    const one = ONES.indexOf(x);
    const ten = TENS.indexOf(x);
    if (one >= 0 && (!last || last === 'hundred' || (last === 'ten' && one > 0 && one < 10))) {
      n += one;
      last = 'one';
      if (one === 0) {
        j++;
        break;
      }
    } else if (ten >= 0 && (!last || last === 'hundred')) {
      n += (ten + 2) * 10;
      last = 'ten';
    } else if (x === 'hundred' && (last === 'one' || last === 'ten')) {
      n *= 100;
      last = 'hundred';
    } else if (x === 'and' && last === 'hundred' && small(w[j + 1])) continue;
    else break;
  }
  return last ? { n, end: j } : null;
}

const digitOf = (w: string | undefined) => {
  if (!w) return -1;
  if (/^\d$/.test(w)) return +w;
  if (w === 'oh' || w === 'o') return 0;
  const d = ONES.indexOf(w);
  return d < 10 ? d : -1;
};

/** Reads any number that starts at word `i`. */
function amountAt(w: string[], i: number): Num | null {
  let j = i;
  let sign = 1;
  if (w[j] === 'minus' || w[j] === 'negative') {
    sign = -1;
    j++;
  }
  const done = (n: number, end: number, scale = 1): Num | null =>
    Number.isFinite(n) ? { n: clean(sign * n), end, scale } : null;

  // "half a million", "a million"
  if (w[j] === 'half' && w[j + 1] === 'a' && (w[j + 2] === 'hundred' || scaleOf(w[j + 2]))) {
    const s = scaleOf(w[j + 2]) || 100;
    return done(s / 2, j + 3, s >= 1000 ? s : 1);
  }
  if (w[j] === 'a' && w[j + 1] === 'dozen') return done(12, j + 2);
  if (w[j] === 'a' && scaleOf(w[j + 1]) > 0 && w[j + 1].length > 3) return scaled(1, j + 1, false);

  const g = groupAt(w, j);
  if (!g) return null;
  // "nineteen ninety four"
  if (!isDigit(w[j]) && g.n >= 10 && g.n <= 99) {
    const d = digitOf(w[g.end + 1]);
    if ((w[g.end] === 'oh' || w[g.end] === 'o') && d > 0) return done(g.n * 100 + d, g.end + 2);
    const b = small(w[g.end]) ? groupAt(w, g.end) : null;
    if (b && b.n >= 10 && b.n <= 99 && !scaleOf(w[b.end])) return done(g.n * 100 + b.n, b.end);
  }
  return scaled(g.n, g.end, isDigit(w[j]));

  function scaled(first: number, at: number, digits: boolean): Num | null {
    let part = first;
    let total = 0;
    let top = 1;
    let floor = Infinity;
    let k = at;
    for (;;) {
      if (w[k] === 'point' && digitOf(w[k + 1]) >= 0) {
        let f = '';
        k++;
        while (digitOf(w[k]) >= 0) f += digitOf(w[k++]);
        part += Number(`0.${f}`);
      } else if (w[k] === 'point' && isDigit(w[k + 1])) {
        part += Number(`0.${w[k + 1]}`);
        k += 2;
      }
      if (w[k] === 'and' && w[k + 1] === 'a' && w[k + 2] === 'half') {
        part += 0.5;
        k += 3;
      }
      if (w[k] === 'dozen') {
        part *= 12;
        k++;
      }
      const s = scaleOf(w[k]);
      if (!s || s >= floor) break;
      total += part * s;
      part = 0;
      top = Math.max(top, s);
      floor = s;
      k++;
      const skip = w[k] === 'and' ? 1 : 0;
      const more = digits && isDigit(w[k + skip]) ? null : groupAt(w, k + skip);
      if (!more || more.n >= s) break;
      // "two thousand and three thousand" is two numbers.
      const next = scaleOf(w[more.end]);
      if (next >= s) break;
      part = more.n;
      k = more.end;
      digits = isDigit(w[k - 1]);
    }
    let n = total + part;
    // "three times ten to the fifth"
    if ((w[k] === 'times' || w[k] === 'x') && (w[k + 1] === '10' || w[k + 1] === 'ten')) {
      let e = k + 2;
      if (w[e] === 'to') {
        e++;
        if (w[e] === 'the') e++;
        if (w[e] === 'power') e++;
        if (w[e] === 'of') e++;
        const p = amountAt(w, e);
        if (p) {
          n *= 10 ** p.n;
          k = p.end;
        }
      }
    }
    return done(n, k, top);
  }
}

const BEFORE_AMOUNT = set(`
um uh er erm hmm hm oh ah well so ok okay alright please just maybe perhaps probably possibly
about around roughly approximately approx circa like say somewhere anything anywhere i i'm
i'll i'd we let's think thinking guess guessing reckon believe suppose bet estimate estimating
go going gonna with for want wanna would like to try enter type put make choose pick bid stake
wager my the a an is it it's be was that's that this must could might should can number answer
final year in at of there anywhere either i've we'd could are were have has had will take give me something close nearly
almost nearly exactly precisely over under from between range span estimate's figure value
`);
const AFTER_AMOUNT =
  /^(or so|or thereabouts|ish|give or take|or something( like that)?|something like that|i think|i guess|i'?d say|please|thanks|thank you|maybe|probably)\b/;
/** Words that turn a number into something else. */
const NOT_UNIT = set('or and to through but not no then if because when');

function startOf(w: string[], most: number): number {
  for (let i = 0; i < w.length && i <= most; i++) {
    if (amountAt(w, i)) return i;
    if (!BEFORE_AMOUNT.has(w[i])) return -1;
  }
  return -1;
}

/** Whether what follows a number is only a unit or a hedge. */
function endsWell(rest: string[], loose: boolean): boolean {
  if (!rest.length || loose) return true;
  const t = rest.join(' ');
  if (AFTER_AMOUNT.test(t)) return true;
  return rest.length <= 3 && !rest.some((x, i) => NOT_UNIT.has(x) || amountAt(rest, i));
}

/**
 * One number said as an answer, such as "about 2.5 million" or "minus 3".
 * `loose` takes a number anywhere in the words.
 */
export function spokenAmount(heard: string, loose = false): number | null {
  const w = tokens(heard);
  let i = startOf(w, 8);
  if (i < 0 && loose) i = w.findIndex((_, k) => amountAt(w, k));
  if (i < 0) return null;
  const r = amountAt(w, i)!;
  return endsWell(w.slice(r.end), loose) ? r.n : null;
}

const JOINS = set('to through thru till until and up -');

/**
 * Two numbers said as a span, lower first: "between 20 and 50", "2 to 5
 * million". `loose` takes them anywhere in the words.
 */
export function spokenSpan(heard: string, loose = false): [number, number] | null {
  const w = tokens(heard);
  let i = startOf(w, 8);
  if (i < 0 && loose) i = w.findIndex((_, k) => amountAt(w, k));
  if (i < 0) return null;
  const a = amountAt(w, i)!;
  let j = a.end;
  // A unit may follow the first number too.
  let skipped = 0;
  while (j < w.length && !JOINS.has(w[j]) && !amountAt(w, j) && skipped < 2) {
    j++;
    skipped++;
  }
  if (!JOINS.has(w[j])) {
    if (!loose || skipped || !amountAt(w, j)) return null;
  } else {
    while (JOINS.has(w[j])) j++;
    if (
      (w[j] === 'at' && (w[j + 1] === 'most' || w[j + 1] === 'least')) ||
      (w[j] === 'no' && w[j + 1] === 'more')
    )
      j += 2;
    while (BEFORE_AMOUNT.has(w[j]) && !amountAt(w, j)) j++;
  }
  const b = amountAt(w, j);
  if (!b || !endsWell(w.slice(b.end), loose)) return null;
  let lo = a.n;
  // "2 to 5 million" shares the scale.
  if (a.scale === 1 && b.scale > 1 && lo > 0 && lo < 1000 && lo * b.scale <= b.n)
    lo = clean(lo * b.scale);
  return lo <= b.n ? [lo, b.n] : [b.n, lo];
}

// Letters

const LETTERS: Record<string, string> = {};
for (const [l, names] of Object.entries({
  a: 'ay eh alpha alfa',
  b: 'be bee bravo',
  c: 'see sea cee charlie',
  d: 'dee delta',
  e: 'ee echo',
  f: 'ef eff foxtrot',
  g: 'gee jee golf',
  h: 'aitch haitch hotel',
  i: 'eye aye india',
  j: 'jay juliet juliett',
  k: 'kay kilo',
  l: 'el ell lima',
  m: 'em mike',
  n: 'en november',
  o: 'oh owe oscar',
  p: 'pee pea papa',
  q: 'queue cue kyu quebec',
  r: 'are ar our romeo',
  s: 'es ess sierra',
  t: 'tee tea tango',
  u: 'you yew uniform',
  v: 'vee victor',
  w: 'doubleyou whiskey whisky',
  x: 'ex ecks xray',
  y: 'why wye yankee',
  z: 'zee zed zulu',
}))
  for (const n of names.split(' ')) LETTERS[n] = l;

/** The letter in `heard`, lowercase: "B", "bee", "B as in bravo", "is there an E". */
export function spokenLetter(heard: string, loose = false): string | null {
  let t = plainWords(heard)
    .replace(/\bdouble ?(u|you)\b/, 'doubleyou')
    .replace(/\bx ray\b/, 'xray')
    .replace(/^(?:(?:um|uh|ok|okay|please|so|well|and) )+(?=\S)/, '')
    .replace(/(?: please)+$/, '');
  const of = (w: string) => (/^[a-z]$/.test(w) ? w : Object.hasOwn(LETTERS, w) ? LETTERS[w] : null);
  const named =
    /^(?:.*\b)?(?:is there|are there|any|i'?ll (?:take|try|guess|go with|have)|i (?:guess|choose|pick|want)|give me|try|guess|choose|pick|letter|go with|how about|what about|let'?s (?:try|do|go with))(?: (?:an?|the|letter|any))*(?= \S)/;
  const rest = t.replace(named, '').trim();
  const led = rest !== t;
  t = rest.replace(/^(?:the )?letter /, '');
  const w = t.split(' ');
  if (w.length === 1) return of(w[0]);
  // "b as in bravo", "b for boy", "b like boy"
  const as = /^(\S+) (?:as in|as for|for|like|is for|in) (?:an? |the )?([a-z]+)/.exec(t);
  if (as) {
    const l = of(as[1]);
    const first = as[2][0];
    if (l && (l === first || /^[a-z]$/.test(as[1]))) return l;
    if (l || as[1].length <= 3) return /^[a-z]$/.test(as[1]) ? as[1] : first;
  }
  if ((led || loose) && w.length <= 3) {
    const l = w.filter((x) => /^[a-z]$/.test(x));
    if (l.length === 1) return l[0];
  }
  if (loose) {
    const m = /\bletter (\S+)/.exec(t);
    if (m) return of(m[1]);
  }
  return null;
}

// Known names

export interface KnownName {
  name: string;
  aliases?: readonly string[];
}

const fold = (t: string) =>
  plainWords(t.normalize('NFD').replace(/\p{M}/gu, '').replace(/&/g, ' and '))
    .replace(/'/g, '')
    .replace(/^the /, '')
    .replace(/\bsaint\b/g, 'st');

/** A rough spelling by sound, so "Filipines" meets "Philippines". */
const sound = (t: string) =>
  t
    .replace(/ /g, '')
    .replace(/ph/g, 'f')
    .replace(/ck|q|c(?=[aoult r])/g, 'k')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/z/g, 's')
    .replace(/gh/g, 'g')
    .replace(/([aeiou])h\b/g, '$1')
    .replace(/ee|ea|ie|y/g, 'i')
    .replace(/oo|ou/g, 'u')
    .replace(/(.)\1+/g, '$1');

/** Edits between two strings, counting a swap of neighbors as one. */
function distance(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let before: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let low = i;
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        d = Math.min(d, before[j - 2] + 1);
      row.push(d);
      low = Math.min(low, d);
    }
    if (low > most) return most + 1;
    before = prev;
    prev = row;
  }
  return prev[b.length];
}

interface Indexed {
  name: string;
  key: string;
  tight: string;
  sound: string;
}
const indexes = new WeakMap<readonly KnownName[], Indexed[]>();
function indexOf(known: readonly KnownName[]): Indexed[] {
  let got = indexes.get(known);
  if (!got) {
    got = known.flatMap((k) =>
      [k.name, ...(k.aliases ?? [])].map((n) => {
        const key = fold(n);
        return { name: k.name, key, tight: key.replace(/ /g, ''), sound: sound(key) };
      }),
    );
    indexes.set(known, got);
  }
  return got;
}

export interface KnownMatch {
  names: string[];
  /** Whether the words matched exactly. */
  exact: boolean;
}

/**
 * The known names `heard` may mean, best first. `loose` also takes a name
 * inside other words and the start of a longer name.
 */
export function matchKnown(
  heard: string,
  known: readonly KnownName[],
  loose = false,
  most = 3,
): KnownMatch | null {
  const all = indexOf(known);
  const whole = tidyText(heard);
  const tries = [...new Set([fold(whole), fold(spokenText(whole))])].filter(Boolean);
  const uniq = (l: string[]) => [...new Set(l)].slice(0, most);
  for (const t of tries) {
    const tight = t.replace(/ /g, '');
    const hits = all.filter((k) => k.key === t || k.tight === tight);
    if (hits.length) return { names: uniq(hits.map((k) => k.name)), exact: true };
  }
  const t = tries[tries.length - 1];
  if (!t) return null;
  const tight = t.replace(/ /g, '');
  const snd = sound(t);
  const room = tight.length <= 3 ? 0 : tight.length <= 5 ? 1 : tight.length <= 9 ? 2 : 3;
  if (room) {
    const scored = all
      .map((k) => ({
        k,
        d:
          k.sound === snd
            ? 0.5
            : Math.min(distance(tight, k.tight, room), distance(snd, k.sound, room) + 0.5),
      }))
      .filter((x) => x.d <= room)
      .sort((x, y) => x.d - y.d);
    if (scored.length) {
      const best = scored[0].d;
      return {
        names: uniq(scored.filter((x) => x.d <= best + 0.5).map((x) => x.k.name)),
        exact: false,
      };
    }
  }
  // "Congo" for several longer names, or "Korea".
  if (tight.length >= 4) {
    const part = [
      ...new Set(all.filter((k) => ` ${k.key} `.includes(` ${t} `)).map((k) => k.name)),
    ];
    if (part.length && part.length <= most && (loose || part.length > 1 || t.includes(' ')))
      return { names: part, exact: false };
  }
  if (loose) {
    const inside = all
      .filter((k) => k.key.length > 2 && ` ${t} `.includes(` ${k.key} `))
      .sort((x, y) => y.key.length - x.key.length);
    if (inside.length) return { names: [inside[0].name], exact: false };
  }
  return null;
}
