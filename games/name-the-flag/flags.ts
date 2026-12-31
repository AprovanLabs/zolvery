// Flags for Name the Flag, and how typed names match them.
import type { Random } from 'zolvery';
import list from './countries.txt';

export const ROUNDS = 5;
export const TRIES = 3;
/** Points for naming a flag on the first, second, and third try. */
export const WORTH = [100, 60, 30];
export const HINT_COST = 20;
export const PER_FILE = 10;
export const DAYS = 44;

export const CONTINENTS: Record<string, string> = {
  europe: 'Europe',
  asia: 'Asia',
  africa: 'Africa',
  americas: 'Americas',
  oceania: 'Oceania',
};

export type Flag = {
  code: string;
  name: string;
  /** The hint. */
  region: string;
  continent: string;
  level: number;
  /** Names the picture in `data/art`. */
  art: string;
};

/** Lower case without accents, punctuation, or a leading "the". */
export function plain(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/['’.]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/^the /, '')
    .replace(/^st /, 'saint ');
}

export interface Country {
  code: string;
  name: string;
  names: string[];
}

let known: Country[] | null = null;
/** Every country a player may name. */
export function countries(): Country[] {
  known ??= list
    .trim()
    .split('\n')
    .map((line) => {
      const [code, ...names] = line.split('|');
      return { code, name: names[0], names: names.map(plain) };
    });
  return known;
}

/** The countries a typed name could mean. */
export function named(typed: string): Country[] {
  const t = plain(typed);
  return t ? countries().filter((c) => c.names.includes(t)) : [];
}

/** Countries whose names begin with, or have a word beginning with, `typed`. */
export function suggest(typed: string, most = 5): Country[] {
  const t = plain(typed);
  if (!t) return [];
  const rank = (c: Country) => {
    let best = 9;
    c.names.forEach((n, i) => {
      const r = n === t ? 0 : n.startsWith(t) ? 1 + (i ? 1 : 0) : n.includes(` ${t}`) ? 3 : 9;
      if (r < best) best = r;
    });
    return best;
  };
  return countries()
    .map((c) => ({ c, r: rank(c) }))
    .filter((x) => x.r < 9)
    .sort((a, b) => a.r - b.r || (a.c.name < b.c.name ? -1 : 1))
    .slice(0, most)
    .map((x) => x.c);
}

export const worth = (misses: number, hinted: boolean) =>
  Math.max(0, (WORTH[misses] ?? 0) - (hinted ? HINT_COST : 0));

export function deal(pool: readonly Flag[], random: Random): Flag[] {
  const mixed = random.shuffle(pool);
  const out: Flag[] = [];
  for (const level of [1, 1, 2, 2, 3]) {
    const free = mixed.filter((f) => !out.some((o) => o.code === f.code));
    const fresh = (f: Flag) => !out.some((o) => o.region === f.region);
    out.push(
      free.find((f) => f.level === level && fresh(f)) ??
        free.find((f) => f.level === level) ??
        free.find(fresh) ??
        free[0],
    );
  }
  return out.sort((a, b) => a.level - b.level);
}

const text = (v: unknown, max: number) => typeof v === 'string' && v.length > 0 && v.length <= max;
const isFlag = (f: any): f is Flag =>
  !!f &&
  text(f.code, 10) &&
  text(f.name, 50) &&
  text(f.region, 40) &&
  typeof f.continent === 'string' &&
  Object.hasOwn(CONTINENTS, f.continent) &&
  [1, 2, 3].includes(f.level) &&
  typeof f.art === 'string' &&
  /^[a-z0-9]{1,40}$/.test(f.art);

/** Reads a list of flags or lists of them. Exactly five are played as given. */
export function readFlags(v: any, random: Random, daily: boolean, day: number): Flag[] {
  const lists: any[] = Array.isArray(v) && Array.isArray(v[0]) ? v : [v];
  const ok =
    lists.length > 0 &&
    lists.every(
      (l) =>
        Array.isArray(l) &&
        l.length >= ROUNDS &&
        l.every(isFlag) &&
        new Set(l.map((f: Flag) => f.code)).size === l.length,
    );
  if (!ok)
    throw new Error(
      'Content is five or more flags, each with code, name, region, continent, level, and art',
    );
  const pool: Flag[] = daily ? lists[day % lists.length] : lists.flat();
  const unique = pool.filter((f, i) => pool.findIndex((g) => g.code === f.code) === i);
  const picked = unique.length === ROUNDS ? unique : deal(unique, random);
  return picked.map(({ code, name, region, continent, level, art }) => ({
    code,
    name,
    region,
    continent,
    level,
    art,
  }));
}
