// Reads several things named in one breath, such as "two aces" or "the three and the seven".
import { plainWords, spokenNumber } from './words';

export interface Pickable {
  label: string;
  aliases?: readonly string[];
}

const FILL = new Set(
  `i i'll ill i'm im i'd id we we'll let's lets let me gonna going want wanna would like to
  will um uh er hmm oh well so ok okay alright please just maybe probably think guess say
  it's its is are be my the a an and also plus then with along together as for both of them
  these those this that it one ones take taking pick picking choose choosing select selecting
  play playing put lay down go going keep hold add throw discard use give answer answers
  choice choices option options card cards final between too now`.split(/\s+/),
);
/** More ways to say that things are given up, for picks that do that. */
const GIVING = new Set(
  `away over off out rid get send toss hand ditch dump chuck trade swap pass passing giving
  throwing discarding`.split(/\s+/),
);
const GIVES = /\b(pass|give|discard|throw|toss|dump|trade|exchange|swap|burn)\b/;
const JOIN = new Set(['and', 'plus', 'then', 'also', 'with']);
const SMALL = new Set(['the', 'a', 'an', 'of', 'and', 'in', 'on', 'at', 'to', 'with', 'for']);
const COUNTS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

const countOf = (w: string) => {
  const n = /^\d{1,2}$/.test(w) ? Number(w) : COUNTS.indexOf(w);
  return Math.max(n, 0);
};
/** Numbers compare as digits, so "3" finds "three". */
const norm = (w: string) => {
  const n =
    spokenNumber(w) ??
    (/s$/.test(w) ? (spokenNumber(w.replace(/e?s$/, '')) ?? spokenNumber(w.slice(0, -1))) : null);
  return n !== null ? `${n}` : w;
};
const tokens = (t: string) => plainWords(t.replace(/&/g, ' and ')).split(' ').filter(Boolean);
/** Whether `said` names `w`, allowing a plural. */
const same = (said: string, w: string) =>
  said === w ||
  said === `${w}s` ||
  said === `${w}es` ||
  (/y$/.test(w) && said === `${w.slice(0, -1)}ies`) ||
  (/s$/.test(w) && said === w.slice(0, -1));

interface Item {
  full: string;
  words: string[];
  /** Items with the same one stand in for each other, such as cards of one rank. */
  kind: string;
}

function itemOf(p: Pickable): Item {
  const raw = tokens(p.label);
  const words = [...raw, ...(p.aliases ?? []).flatMap(tokens)].map(norm);
  const full = raw.map(norm).join(' ');
  return { full, words, kind: full.replace(/ of (spades|hearts|clubs|diamonds)\b.*/, '') };
}

/**
 * The items `heard` names, in the order said, or null when any part of it
 * names nothing here. `also` holds words of the action itself, such as "bluff".
 */
export function spokenPicks(
  heard: string,
  items: readonly Pickable[],
  also: readonly string[] = [],
): number[] | null {
  const all = items.map(itemOf);
  const known = new Set(also.flatMap(tokens));
  const gives = also.some((a) => GIVES.test(plainWords(a)));
  const free = (w: string) => FILL.has(w) || known.has(w) || (gives && GIVING.has(w));
  // "A pair of kings", "two threes as aces".
  let said = tokens(heard)
    .join(' ')
    .replace(/\b(a )?(pair|couple) of\b/g, 'two')
    .split(' ')
    .filter(Boolean);
  const as = said.indexOf('as');
  if (as > 0 && said.slice(as + 1).every((w) => free(w))) said = said.slice(0, as);

  const taken: number[] = [];
  const left = () => all.map((_, i) => i).filter((i) => !taken.includes(i));
  const has = (i: number, w: string) => all[i].words.some((x) => same(norm(w), x));
  const matching = (ws: string[]) => {
    const exact = ws.map(norm).join(' ');
    const whole = left().filter((i) => all[i].full === exact);
    if (whole.length) return whole;
    const core = ws.filter((w) => !SMALL.has(w));
    if (!core.length) return [];
    return left().filter((i) => core.every((w) => has(i, w)));
  };
  const alike = (hits: number[]) => hits.every((i) => all[i].kind === all[hits[0]].kind);

  /** How many of the words from `i` name something, longest first. */
  const read = (i: number): { hits: number[]; end: number; ws: string[] } | null => {
    let best: { hits: number[]; end: number; ws: string[] } | null = null;
    for (let j = i + 1; j <= Math.min(said.length, i + 10); j++) {
      const w = said[j - 1];
      const ws = said.slice(i, j);
      const exact = left().some((k) => all[k].full === ws.map(norm).join(' '));
      if (!exact && (SMALL.has(w) || JOIN.has(w))) continue;
      if (!exact && j === i + 1 && FILL.has(w) && !countOf(w)) continue;
      if (!exact && ws.some((x) => JOIN.has(x))) continue;
      const hits = matching(ws);
      if (hits.length && (!best || hits.length <= best.hits.length || exact))
        best = { hits, end: j, ws };
    }
    return best;
  };

  for (let i = 0; i < said.length; ) {
    const w = said[i];
    // "two aces", "both aces", "all the kings".
    let many = w === 'both' ? 2 : w === 'all' || w === 'every' ? -1 : countOf(w);
    if (many) {
      let j = i + 1;
      while (j < said.length && ['of', 'the', 'my', 'these', 'those'].includes(said[j])) j++;
      if (many < 0 && countOf(said[j] ?? '')) many = countOf(said[j++]);
      const r =
        (j < said.length && said[i + 1] !== 'of') || many === -1 || w === 'both' ? read(j) : null;
      const whole = read(i);
      if (r && !(whole && whole.end >= r.end)) {
        const n = many < 0 ? r.hits.length : many;
        if (!alike(r.hits) || r.hits.length < n) return null;
        taken.push(...r.hits.slice(0, n));
        i = r.end;
        continue;
      }
    }
    const r = read(i);
    if (r) {
      if (!alike(r.hits)) return null;
      taken.push(r.hits[0]);
      i = r.end;
      continue;
    }
    if (!free(w)) return null;
    i++;
  }
  return taken.length ? taken : null;
}

const DONE =
  /^(ok |okay |alright |and )?((i'?m |i am |we'?re )?(all )?(done|finished|good|ready|set)|that'?s (it|all|them|everything|my (answer|move|pick|play))|that is (it|all)|that'?ll do|that will do|that'?s good|finish|submit|lock (it |them )?in|go|go for it|let'?s go|(play|take|keep|pick|choose|submit|use|lay|throw|discard|send|confirm|lay down|put down)( (it|them|these|those|both|this|that|em|'em))?( down| in)?( cards?)?)( now| please)?$/;

/** Whether `heard` ends a round of picking. */
export const donePicking = (heard: string) => DONE.test(plainWords(heard));
