// Counts syllables and lays words out as a haiku.
import exceptions from './exceptions.txt';

const HEAD =
  /^(some|where|else|home|life|side|white|house|fire|shore|lone|love|time|like|note|care|hope|safe|base|wake|make|take|late|bare|dare|more|nine|sure|pure|rare|wide|wise|close|grave|horse|noise|peace|pine|rose|stone|bone|name|game|same|move|live|give|come|face|place|price|space|race|state|date|blue|true|awe|eye)(?=[bcdfghjklmnpstvwz][a-z]*[aeiouy])/;
const TAIL =
  /([aeiouy](?:[^aeiouy]|[^aeiouy]{2}))e(ly|ful|fully|less|lessly|ment|ments|ness|nesses|some|body|thing|things|times?|where|ones?|days?|lights?|lines?|work|ways?|wards?|back|books?|makers?|man|men|lands?|ships?|falls?|fly|flies|balls?|berry|berries|woods?|yards?|rooms?|sides?|places?|scapes?|wise|like|bound|holds?|birds?|fish|drops?|flakes?|storms?|shine|sets?|rises?|boats?|box|boxes|tops?|walks?|paths?|steps?|stones?|mates?|made|take|taken|come|comes|give|given)$/;

/** Guesses the syllables in a lowercase word of the letters a to z. */
export function estimate(word: string) {
  if (word.length <= 3) return /^[aeiou][bcdfghjklmnpqrstvwxz][ao]$/.test(word) ? 2 : 1;
  let n = 0;
  let w = word.replace(TAIL, '$1$2').replace(HEAD, (m) => m.slice(0, -1));
  w = w
    .replace(/^every/, 'evry')
    .replace(/ically$/, 'icly')
    .replace(/qu/g, 'q')
    .replace(/^gu(?=[aeiy])/, 'g')
    .replace(/ngu(?=[aeio])/g, 'ng')
    .replace(/([oa])gue(s?)$/, '$1g$2')
    .replace(/^y/, '')
    .replace(/([aeiou])y(?=[aeiou])/g, '$1j')
    .replace(/([aeiou])ing/, '$1jing')
    .replace(/ying/, 'yjing');

  if (/(sm|thm)s?$/.test(w)) n++;
  if (/[^aeiouyl]le[ds]?$|[^aeiouylrw]res?$/.test(w)) {
    // table, candles, acre
  } else if (/[^aeiouy]es$/.test(w)) {
    if (!/(s|x|z|ch|sh|c|g)es$/.test(w)) w = w.slice(0, -2);
  } else if (/[^aeiouytd]ed$/.test(w)) {
    w = w.slice(0, -2);
  } else if (/[^aeiouy]e$/.test(w) && /[aeiouy]/.test(w.slice(0, -1))) {
    w = w.slice(0, -1);
  }
  if (/[aeiouy][^aeiouylrw]+l(ing|er|ers)$/.test(w)) n++;

  w = w
    .replace(/(?:[tsc]h?|x)i(?=[ao])/g, 'c')
    .replace(/gi(?=o)/g, 'g')
    .replace(/[dg]eo(?=[un])/g, 'go')
    .replace(/[ln]i(?=on)/g, 'n');
  n += (w.match(/[aeiouy]+/g) || []).length;
  const split = w.match(
    /ia|io|iu|ua|uo|ue(?=[lnt])|uu|eo|ii|ao|oe(?=[tm])|ie(?=t|rs?$|st$|ty|nce|nt)|ea(?=lity)|reat(?=[eio])|ee(?=able)/g,
  );
  if (split) n += split.length;
  return Math.max(1, n);
}

// Each line is a word and one digit, sorted. The rules load afresh on every
// move, so lookups search the text without parsing it.
function known(word: string): number {
  let lo = 0;
  let hi = exceptions.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const start = mid ? exceptions.lastIndexOf('\n', mid - 1) + 1 : 0;
    const end = exceptions.indexOf('\n', start);
    const at = exceptions.slice(start, end - 1);
    if (at === word) return Number(exceptions[end - 1]);
    if (at < word) lo = end + 1;
    else hi = start;
  }
  return 0;
}

const count = (w: string) => known(w) || estimate(w);

const ONES = [2, 1, 1, 1, 1, 1, 1, 2, 1, 1];
const TEENS = [1, 3, 1, 2, 2, 2, 2, 3, 2, 2];

/** Syllables in a whole number read aloud. */
function spoken(digits: string): number {
  if (digits.length > 4 || (digits.length > 1 && digits[0] === '0'))
    return [...digits].reduce((n, d) => n + ONES[Number(d)], 0);
  const n = Number(digits);
  if (n === 0) return 2;
  const small = (k: number): number => {
    if (k === 0) return 0;
    if (k < 10) return ONES[k];
    if (k < 20) return TEENS[k - 10];
    if (k < 100) return (k >= 70 && k < 80 ? 3 : 2) + small(k % 10);
    return ONES[Math.floor(k / 100)] + 2 + small(k % 100);
  };
  return n < 1000 ? small(n) : ONES[Math.floor(n / 1000)] + 2 + small(n % 1000);
}

function part(raw: string): number {
  if (/^[0-9]+$/.test(raw)) return spoken(raw);
  const w = raw.replace(/'/g, '');
  if (!/^[a-z]+$/.test(w)) return 1;
  const whole = known(w);
  if (whole) return whole;
  if (raw.includes("'")) {
    const [stem, tail] = raw.split("'");
    if (!stem) return count(w);
    if (
      tail === 's' ||
      tail === 'd' ||
      tail === 'll' ||
      tail === 're' ||
      tail === 've' ||
      tail === 'm'
    )
      return count(stem) + (tail === 's' && /(s|x|z|ch|sh|[cs]e|ge)$/.test(stem) ? 1 : 0);
    if (tail === 't' && stem.endsWith('n')) {
      const base = stem.slice(0, -1);
      if (/^(wo|do|ca|ai|sha|are|were)$/.test(base)) return 1;
      return count(base) + 1;
    }
  }
  return estimate(w);
}

/** Syllables in one written word. A word that can't be read counts as one. */
export function syllables(word: string): number {
  const clean = word
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u2018\u2019]/g, "'");
  let n = 0;
  for (const piece of clean.split(/[-/_.]+/)) {
    const p = piece.replace(/^[^a-z0-9\u00c0-\uffff]+|[^a-z0-9\u00c0-\uffff]+$/g, '');
    if (p && /[a-z0-9\u00c0-\uffff]/.test(p)) n += part(p);
  }
  return n || 1;
}

export const SHAPE = [5, 7, 5];
export const MAX_TEXT = 200;
export const MAX_WORD = 24;
const unsafe = (text: string) => {
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 32 && c !== 9 && c !== 10 && c !== 13) return true;
    if ((c >= 0x7f && c <= 0x9f) || c === 0x200b || c === 0x200e || c === 0x200f) return true;
    if ((c >= 0x2028 && c <= 0x202e) || (c >= 0x2060 && c <= 0x2069) || c === 0xfeff) return true;
  }
  return false;
};

const READABLE = /[a-zA-Z0-9\u00c0-\uffff]/;

/** Splits text into words. Dashes separate words, and lone punctuation joins a neighbor. */
export function words(text: string): string[] {
  const out: string[] = [];
  let lead = '';
  const parts = text.replace(/[\u2013\u2014\u2026]|-{2,}|\.{3,}/g, (m) => `${m} `).split(/\s+/);
  for (const p of parts) {
    if (!p) continue;
    if (READABLE.test(p)) {
      out.push(lead + p);
      lead = '';
    } else if (out.length) out[out.length - 1] += p;
    else lead += p;
  }
  if (lead) out.push(lead);
  return out;
}

export interface Line {
  words: string[];
  count: number;
  goal: number;
}

export interface Haiku {
  lines: Line[];
  /** Words left after the third line. */
  extra: string[];
  exact: boolean;
}

/** Fills each line with whole words while it is under its count. */
export function lay(text: string): Haiku {
  const all = words(text);
  let i = 0;
  const lines = SHAPE.map((goal) => {
    const line: Line = { words: [], count: 0, goal };
    while (line.count < goal && i < all.length) {
      line.count += syllables(all[i]);
      line.words.push(all[i++]);
    }
    return line;
  });
  const extra = all.slice(i);
  return { lines, extra, exact: !extra.length && lines.every((l) => l.count === l.goal) };
}

export const textOf = (h: Haiku) => h.lines.map((l) => l.words.join(' '));

/** Why this text can't be submitted, or null when it can. */
export function problem(text: unknown): string | null {
  if (typeof text !== 'string' || !text.trim()) return 'Write a haiku first';
  if (text.length > MAX_TEXT) return 'That haiku is too long';
  if (unsafe(text)) return 'Use plain letters and punctuation';
  if (words(text).some((w) => w.length > MAX_WORD)) return 'One of those words is too long';
  const h = lay(text);
  const long = h.lines.findIndex((l) => l.count > l.goal);
  if (long >= 0) {
    const l = h.lines[long];
    return `Line ${long + 1} has ${l.count} syllables and needs ${l.goal}`;
  }
  if (h.extra.length) return 'There are words left after the third line';
  if (!h.exact) return 'Finish all three lines';
  return null;
}
