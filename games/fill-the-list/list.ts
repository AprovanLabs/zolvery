// A list for Fill the List. Entries are "Name|alias|alias".
import { matchTyped, typedKey } from 'zolvery';

export const MISSES = 3;

export type List = {
  title: string;
  topic: string;
  /** Where the facts come from, or what counts. */
  note?: string;
  /** Whether the order is a ranking. */
  ranked?: boolean;
  items: string[];
  /** A detail for each item, shown once it is found. */
  facts?: string[];
  /** Whether facts show from the start as clues. */
  clues?: boolean;
  /** Near misses and arguable answers, which cost nothing. */
  close?: string[];
  /** Other real answers, so a slip toward one isn't taken for an item. */
  others?: string;
};

const text = (v: unknown, max = 80) => typeof v === 'string' && v.length > 0 && v.length <= max;
const texts = (v: unknown, max: number, len = 160) =>
  Array.isArray(v) && v.length <= max && v.every((t) => text(t, len));

export function readList(v: unknown): List {
  const l = v as List;
  const bad = (why: string) => new Error(`List: ${why}`);
  if (!l || typeof l !== 'object' || !text(l.title) || !text(l.topic, 30))
    throw bad('needs a title and a topic');
  if (!texts(l.items, 16) || l.items.length < 5) throw bad('needs 5 to 16 items');
  if (l.facts !== undefined && (!texts(l.facts, 16, 40) || l.facts.length !== l.items.length))
    throw bad('needs one fact per item');
  if (l.close !== undefined && !texts(l.close, 60)) throw bad('bad list of near misses');
  if (l.note !== undefined && !text(l.note, 160)) throw bad('note is too long');
  if (l.others !== undefined && !text(l.others, 8000)) throw bad('bad list of other answers');
  return l;
}

export type Judged = { kind: 'hit'; i: number } | { kind: 'close'; i: number } | { kind: 'miss' };

/** Words that often ride along with a name, as in "Nile River" or "Mount Everest". */
const EXTRA = /^(mount|mt\.?|lake|river|the) | (river|lake|mountains?|system|bear|ocean|desert)$/i;

/** Reads a guess. A name two items share goes to one not yet found. */
export function judge(l: List, guess: string, found: readonly number[]): Judged {
  const first = look(l, guess, found);
  if (first.kind !== 'miss') return first;
  const bare = guess.replace(EXTRA, '').trim();
  return bare && bare !== guess ? look(l, bare, found) : first;
}

function look(l: List, guess: string, found: readonly number[]): Judged {
  const key = typedKey(guess);
  const exact = l.items.flatMap((e, i) =>
    e.split('|').some((n) => typedKey(n) === key) ? [i] : [],
  );
  if (exact.length) return { kind: 'hit', i: exact.find((i) => !found.includes(i)) ?? exact[0] };
  const close = l.close ?? [];
  const all = [...l.items, ...close, ...(l.others ? l.others.split(';') : [])];
  const i = matchTyped(guess, all);
  if (i < 0) return { kind: 'miss' };
  if (i < l.items.length) return { kind: 'hit', i };
  if (i < l.items.length + close.length) return { kind: 'close', i: i - l.items.length };
  return { kind: 'miss' };
}
