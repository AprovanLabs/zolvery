// Matching typed answers in quizzes. An entry is its name followed by other
// accepted names, split by "|": "United States|USA|America".

/** The longest typed answer worth reading. */
export const TYPED_MAX = 60;

/** The name an entry shows. */
export const entryName = (entry: string) => {
  const at = entry.indexOf('|');
  return at < 0 ? entry : entry.slice(0, at);
};

/** Trimmed text from a player, or '' when there is nothing to read. */
export function typedText(v: unknown): string {
  if (typeof v !== 'string' || v.length > TYPED_MAX * 2) return '';
  const t = v.replace(/\s+/g, ' ').trim().slice(0, TYPED_MAX);
  return typedKey(t) ? t : '';
}

/** What two spellings of one answer share: no case, accents, spaces, marks, or leading "the". */
export function typedKey(text: string): string {
  const t = text
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/ø/g, 'o')
    .replace(/ł/g, 'l')
    .replace(/ß/g, 'ss')
    .replace(/æ/g, 'ae')
    .replace(/đ/g, 'd')
    .replace(/ı/g, 'i');
  const plain = /[^\x20-\x7e]/.test(t) ? t.normalize('NFD').replace(/[\u0300-\u036f]/g, '') : t;
  const words = plain
    .replace(/['’ʻ`]/g, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  if (words.length > 1 && words[0] === 'the') words.shift();
  return words.map((w, i) => (w === 'st' && i < words.length - 1 ? 'saint' : w)).join('');
}

/** Edits between two keys, counting a swap of neighbors as one. Stops past `max`. */
function edits(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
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
      if (d < low) low = d;
    }
    if (low > max) return max + 1;
    before = prev;
    prev = row;
  }
  return prev[b.length];
}

/** Slips forgiven in a key of this length. */
const slack = (n: number) => (n < 5 ? 0 : n < 9 ? 1 : 2);
const digits = (k: string) => k.replace(/\D/g, '');

/**
 * The index of the entry `text` names, or -1. An exact match wins. Otherwise
 * a small slip is forgiven when one entry is clearly nearest, so list near
 * neighbors such as "Iran" beside "Iraq" even when only one is right.
 */
export function matchTyped(text: string, entries: readonly string[]): number {
  const key = typedKey(text);
  if (!key) return -1;
  const keys = entries.map((e) => e.split('|').map(typedKey));
  const exact = keys.findIndex((k) => k.includes(key));
  if (exact >= 0) return exact;
  const max = slack(key.length);
  if (!max) return -1;
  // "Henry V" and "Henry VI" are different people.
  const numeral = (t: string) => /\s([ivx]+)\s*$/i.exec(t)?.[1].toLowerCase() ?? '';
  const nth = numeral(text);
  const nums = digits(key);
  let best = -1;
  let least = max + 1;
  let tied = false;
  keys.forEach((names, i) => {
    let d = max + 1;
    for (let n = 0; n < names.length; n++) {
      const k = names[n];
      if (Math.abs(k.length - key.length) > max || k.length < 4) continue;
      if ((nth || /[ivx]$/.test(k)) && numeral(entries[i].split('|')[n]) !== nth) continue;
      if ((nums || /\d/.test(k)) && digits(k) !== nums) continue;
      const e = edits(key, k, Math.min(max, slack(k.length) || 1));
      if (e <= Math.min(max, slack(k.length) || 1) && e < d) d = e;
    }
    if (d < least) {
      least = d;
      best = i;
      tied = false;
    } else if (d === least && d <= max) tied = true;
  });
  return tied ? -1 : best;
}
