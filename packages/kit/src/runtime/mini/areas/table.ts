// Checks what a view says about crowded tables and maps.
import type { MiniTableCue, MiniTablePlace, MiniTableThing } from '../../../mini/areas/table';
import { isCard } from '../../../play/cards';
import { check, copy, isObject } from '../../check';
import { CUE_CHARS } from './limits';

const MOST = 300;
const PLACES: readonly MiniTablePlace[] = ['corner', 'below', 'above', 'middle'];

const text = (v: unknown, most: number, what: string): string => {
  check(typeof v === 'string' && v.length > 0 && v.length <= most, `cues.table: ${what}`);
  return v;
};
const index = (v: unknown, n: number): number => {
  check(Number.isInteger(v) && (v as number) >= 0 && (v as number) < n, 'cues.table: bad index');
  return v as number;
};
const texts = (v: unknown, count: number, most: number, what: string): string[] => {
  check(Array.isArray(v) && v.length <= count, `cues.table: ${what}`);
  return v.map((t) => text(t, most, what));
};

function thing(t: any, n: number): MiniTableThing {
  check(isObject(t), 'cues.table: a thing is an object');
  const out: MiniTableThing = {};
  if (t.at !== undefined) {
    check(
      (Number.isInteger(t.at) && t.at >= 0 && t.at < 1000) ||
        (typeof t.at === 'string' && /^[\w-]{1,24}:e?\d{1,3}$/.test(t.at)),
      'cues.table: `at` is an index or "part:index"',
    );
    out.at = t.at;
  }
  if (t.name !== undefined) out.name = text(t.name, 60, 'name');
  if (t.also !== undefined) out.also = texts(t.also, 8, 40, 'also');
  if (t.card !== undefined) {
    check(isCard(t.card), 'cues.table: bad card');
    out.card = t.card;
  }
  if (t.meld !== undefined) {
    check(Array.isArray(t.meld) && t.meld.length <= 13 && t.meld.every(isCard), 'cues.table: meld');
    out.meld = t.meld;
  }
  if (t.n !== undefined) out.n = index(t.n, 1000);
  if (t.in !== undefined) out.in = index(t.in, n);
  if (t.ends !== undefined) {
    check(Array.isArray(t.ends) && t.ends.length === 2, 'cues.table: ends');
    out.ends = [index(t.ends[0], n), index(t.ends[1], n)];
  }
  if (t.xy !== undefined) {
    check(Array.isArray(t.xy) && t.xy.length === 2, 'cues.table: xy');
    out.xy = [index(t.xy[0], 101), index(t.xy[1], 101)];
  }
  if (t.on) out.on = true;
  if (t.find !== undefined) out.find = text(t.find, 80, 'find');
  if (t.skip !== undefined) out.skip = index(t.skip, 500);
  if (t.tag !== undefined) out.tag = text(t.tag, 16, 'tag');
  if (t.quiet) out.quiet = true;
  return out;
}

export function checkTable(v: unknown): MiniTableCue {
  const c = copy<any>(v, 'cues.table', CUE_CHARS);
  check(isObject(c) && Array.isArray(c.things), 'cues.table needs a list of things');
  check(c.things.length <= MOST, `cues.table holds at most ${MOST} things`);
  const out: MiniTableCue = { things: c.things.map((t: unknown) => thing(t, c.things.length)) };
  if (c.noun !== undefined) out.noun = text(c.noun, 20, 'noun');
  if (c.bare === false) out.bare = false;
  if (c.pairs) out.pairs = true;
  if (c.either) out.either = true;
  if (c.runs) out.runs = true;
  if (c.fuzzy) out.fuzzy = true;
  if (c.chain) out.chain = true;
  if (c.verbs !== undefined) {
    check(isObject(c.verbs), 'cues.table: verbs');
    const all = Object.entries(c.verbs);
    check(all.length <= 12, 'cues.table: at most 12 verbs');
    out.verbs = {};
    for (const [k, l] of all) out.verbs[text(k, 20, 'verb')] = texts(l, 16, 30, 'verbs');
  }
  if (c.ask !== undefined) out.ask = text(c.ask, 60, 'ask');
  if (c.place !== undefined) {
    check(PLACES.includes(c.place), 'cues.table: place');
    out.place = c.place;
  }
  return out;
}
