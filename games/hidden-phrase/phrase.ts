// Sayings for Hidden Phrase. In the list, "# Category" starts a group and
// each line after it is one phrase. A puzzle is written "Category: phrase".

export const MISSES = 6;
export const HIDDEN = '_';

export interface Phrase {
  category: string;
  text: string;
}

export const isLetter = (c: string) => c >= 'a' && c <= 'z' && c.length === 1;

export function readList(list: string): Phrase[] {
  const groups: Phrase[][] = [];
  for (const raw of list.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#')) groups.push([{ category: line.slice(1).trim(), text: '' }]);
    else
      groups[groups.length - 1].push({
        category: groups[groups.length - 1][0].category,
        text: line,
      });
  }
  // Take one from each group in turn, so categories mix from day to day.
  const out: Phrase[] = [];
  const most = Math.max(...groups.map((g) => g.length));
  for (let i = 1; i < most; i++) for (const g of groups) if (g[i]) out.push(g[i]);
  return out;
}

export const write = (p: Phrase) => `${p.category}: ${p.text}`;

export function parse(text: unknown): Phrase {
  const bad = () => new Error('Write a phrase like "Food: a piece of cake"');
  if (typeof text !== 'string') throw bad();
  const at = text.indexOf(':');
  if (at < 1) throw bad();
  const category = text.slice(0, at).trim();
  const phrase = text
    .slice(at + 1)
    .trim()
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/\s+/g, ' ');
  if (!category || category.length > 30) throw bad();
  if (!/^[a-z][a-z ,'-]{4,59}$/.test(phrase) || phrase.split(' ').some((w) => w.length > 13))
    throw new Error('Use 5 to 60 letters, spaces, commas, hyphens, and apostrophes');
  return { category, text: phrase };
}

export function mask(text: string, tried: string): string {
  let out = '';
  for (const c of text) out += isLetter(c) && !tried.includes(c) ? HIDDEN : c;
  return out;
}

export function misses(text: string, tried: string): number {
  let n = 0;
  for (const c of tried) if (!text.includes(c)) n++;
  return n;
}

const ORDER = 'etaoinshrdlcumwfgypbvkjxqz';

/** The likeliest next letter, judging by the known phrases that still fit. */
export function suggest(list: Phrase[], category: string, shown: string, tried: string): string {
  const fits = list.filter((p) => p.category === category && mask(p.text, tried) === shown);
  let best = '';
  let top = -1;
  for (const c of ORDER) {
    if (tried.includes(c)) continue;
    const n = fits.filter((p) => p.text.includes(c)).length;
    if (n > top) {
      top = n;
      best = c;
    }
  }
  return best;
}
