// Reads places and telling words out of labels.

const STOP = new Set(
  'a an the of to in on at and or with from for by is it its this that your you my here there be as into onto'.split(
    ' ',
  ),
);

export const plain = (t: string) =>
  t
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’']/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

const stem = (w: string) =>
  w.length > 3 && w.endsWith('s') && !w.endsWith('ss') && !/\d/.test(w) ? w.slice(0, -1) : w;

/** The words of a label that carry meaning. */
export const wordsOf = (t: string): string[] =>
  plain(t)
    .split(' ')
    .filter((w) => w && !STOP.has(w))
    .map(stem);

export type Place = { rc: [number, number] } | { sq: string };

const RC = /\brow\s*(\d{1,2})\s*[,;/ -]*\s*(?:and\s+)?col(?:umn)?\.?\s*(\d{1,2})\b/i;
const CR = /\bcol(?:umn)?\.?\s*(\d{1,2})\s*[,;/ -]*\s*(?:and\s+)?row\s*(\d{1,2})\b/i;
const SHORT = /\br(\d{1,2})\s*c(\d{1,2})\b/i;
const PAIR = /^\(?(\d{1,2})\s*,\s*(\d{1,2})\)/;
const SQ = /^([a-z])(\d{1,2})(?=$|[\s,:;.)])/i;
const AT = /\b(?:at|on) ([a-t])(\d{1,2})(?=$|[,:;.])/i;

/** The board position a label names, if it names one. */
export function placeIn(t: string): Place | null {
  const s = t.trim();
  let m = RC.exec(s) ?? SHORT.exec(s) ?? PAIR.exec(s);
  if (m) return { rc: [+m[1], +m[2]] };
  m = CR.exec(s);
  if (m) return { rc: [+m[2], +m[1]] };
  m = SQ.exec(s) ?? AT.exec(s);
  if (m) return { sq: `${m[1].toLowerCase()}${+m[2]}` };
  return null;
}

export const placeKey = (p: Place | null) => (!p ? '' : 'rc' in p ? `${p.rc[0]},${p.rc[1]}` : p.sq);

/** A label without the position it names. */
export const restOf = (t: string) =>
  t
    .trim()
    .replace(RC, ' ')
    .replace(CR, ' ')
    .replace(SHORT, ' ')
    .replace(PAIR, ' ')
    .replace(SQ, ' ')
    .replace(AT, ' ')
    .replace(/\bregion \d+/gi, ' ')
    .replace(/^place \d+/i, ' ');

/** Numbered names such as "station 4" or "pit 2". */
export function numbered(t: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of restOf(t)
    .toLowerCase()
    .matchAll(/\b([a-z]{3,})\s+#?(\d{1,3})\b(?!\s*(?:of|points?|stones?|cards?)\b)/g)) {
    const w = m[1];
    if (
      STOP.has(w) ||
      /^(with|has|holds?|shows?|showing|worth|takes?|scores?|moves?|value|total|count|top|holding|region)$/.test(
        w,
      )
    )
      continue;
    if (!out.has(w)) out.set(w, m[2]);
  }
  return out;
}

/** The first clause of a label, which usually names the thing. */
export const headOf = (t: string) => plain(t.split(/[,:;(.–—]| - /)[0]);

/** The side of a cell a line lies on, as in "top of row 1, column 2" or "a5 left". */
export function sideOf(t: string): string {
  const s = t.toLowerCase();
  const m =
    /\b(top|bottom|left|right)(?: side| edge)? of\b/.exec(s) ??
    /^(?:[a-z]\d{1,2}|row \d+,? col(?:umn)? \d+),? (top|bottom|left|right)\b/.exec(s);
  return m?.[1] ?? '';
}

const CARD =
  /\b(ace|two|three|four|five|six|seven|eight|nine|ten|jack|queen|king|\d{1,2}) of (spades|hearts|diamonds|clubs)\b/gi;
const RANKS = 'ace two three four five six seven eight nine ten jack queen king'.split(' ');

/** Playing cards named in a label, in order. */
export const cardsIn = (t: string) =>
  [...t.matchAll(CARD)].map((m) => {
    const r = m[1].toLowerCase();
    return `${RANKS[+r - 1] ?? r} of ${m[2].toLowerCase()}`;
  });

export const numbersIn = (t: string) => t.match(/\d+/g) ?? [];
