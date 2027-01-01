// Invented names for towns, hills, and harbors.
import type { Random } from '../api';

/** The kind of place a name suits. */
export type PlaceKind = 'plain' | 'mountain' | 'coast' | 'pass' | 'region' | 'wood' | 'park';

const HEADS =
  'Ash Bel Cor Dun Elm Fen Gar Hal Ith Kel Lor Mar Nor Oak Pel Quin Ros Sel Tam Ul Ver Wil Yor Brin Cal Dor Esk Fal Glen Holl Iver Jun Kes Lin Mor Nim Orr Pen Ril Sor Tor Wes'.split(
    ' ',
  );
const TAILS: Record<string, string[]> = {
  plain: ['ford', 'dale', 'mere', 'wick', 'by', 'stead', 'holm', 'vale', 'ley', 'ton'],
  mountain: ['fell', 'crag', 'tor', 'horn', 'pike', 'scar'],
  coast: ['haven', 'mouth', 'ness', 'port', 'cove', 'strand', 'quay'],
  pass: ['gate', 'gap', 'narrows', 'bridge', 'way'],
  region: ['mark', 'land', 'reach', 'wold', 'shire', 'moor', 'march', 'fold'],
  wood: ['wood', 'holt', 'hurst', 'grove', 'shaw', 'wold'],
  park: [' Green', ' Common', ' Park', ' Fields', ' Walk', ' Gardens', ' Meadow', ' Heath'],
};

/** Hands out names that differ, cycling through first syllables. */
export function namer(
  d: () => number,
  heads: readonly string[] = HEADS,
  tails?: readonly string[],
  taken: readonly string[] = [],
  longest = Infinity,
  every = false,
) {
  const used = new Set<string>(taken);
  const roll = (n: number) => Math.floor(d() * n);
  let h = roll(heads.length);
  // `territoryMap` keeps its old stride of 7, so its maps come out as before.
  let stride = 7;
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  if (every) while (gcd(stride, heads.length) !== 1) stride++;
  return (kind: string) => {
    let ends = tails ?? TAILS[kind] ?? TAILS.plain;
    if (longest < Infinity) {
      const short = ends.filter((t) => t.length + 3 <= longest);
      ends = short.length
        ? short
        : ends
            .slice()
            .sort((a, b) => a.length - b.length)
            .slice(0, 1);
    }
    let name = '';
    for (let tries = 0; tries <= 60; tries++) {
      h = (h + stride) % heads.length;
      name = heads[h] + ends[roll(ends.length)];
      if (name.length > longest && tries < 60) continue;
      if (!used.has(name)) break;
      if (tries === 60) {
        let k = 2;
        while (used.has(`${name} ${k}`)) k++;
        name = `${name} ${k}`;
      }
    }
    used.add(name);
    return name;
  };
}

export interface PlaceNameOptions {
  /** The kind of place, one for all or one per name. Defaults to `plain`. */
  kind?: PlaceKind | readonly PlaceKind[];
  /** First parts of your own, such as `['Ash', 'Bel']`. */
  heads?: readonly string[];
  /** Endings of your own, such as `['ford', 'by']`. */
  tails?: readonly string[];
  /** Most letters in a name, for tight labels. Kept wherever the parts allow. */
  longest?: number;
  /** Names already in use. */
  taken?: readonly string[];
}

/**
 * Invents `count` different place names, such as Ashford or Kelhaven.
 * Neighboring names start differently, so they are easy to tell apart.
 */
export function placeNames(random: Random, count: number, o: PlaceNameOptions = {}): string[] {
  const name = namer(
    () => random.next(),
    o.heads?.length ? o.heads : HEADS,
    o.tails?.length ? o.tails : undefined,
    o.taken,
    o.longest,
    true,
  );
  const out: string[] = [];
  for (let i = 0; i < count; i++)
    out.push(
      name(typeof o.kind === 'string' || !o.kind ? (o.kind ?? 'plain') : (o.kind[i] ?? 'plain')),
    );
  return out;
}
