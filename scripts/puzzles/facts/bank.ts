// The shared fact bank. Every fact names its source, license, the day it was
// checked, how hard it is, and where it stands in review. See README.md.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export const HERE = resolve('scripts/puzzles/facts');
const BANK = resolve(HERE, 'bank');

/** Where facts come from. Players read `name` unless a fact names its publisher. */
export const SOURCES = {
  wikidata: { name: 'Wikidata', license: 'CC0 1.0' },
  worldbank: { name: 'World Bank, World Development Indicators', license: 'CC BY 4.0' },
  nasa: { name: 'NASA planetary fact sheets', license: 'Public domain' },
  census: { name: 'US Census Bureau', license: 'Public domain' },
  naturearth: { name: 'Natural Earth', license: 'Public domain' },
  geonames: { name: 'GeoNames', license: 'CC BY 4.0' },
  // Single figures read from a published page. Bare figures carry no copyright.
  published: { name: 'Published figure', license: 'Uncopyrightable fact' },
  arithmetic: { name: 'Arithmetic', license: 'Uncopyrightable fact' },
  words: { name: 'ConceptNet Numberbatch and GloVe', license: 'CC BY-SA 4.0 and PDDL 1.0' },
  zolvery: { name: 'Written for Zolvery', license: 'Zolvery' },
} as const;
export type SourceId = keyof typeof SOURCES;

/**
 * `unchecked`: written for a game and not confirmed against a source.
 * `checked`: a script confirmed it against its source.
 * `approved` and `rejected`: a person's decision.
 */
export type Review = 'unchecked' | 'checked' | 'approved' | 'rejected';
export const REVIEWS: Review[] = ['unchecked', 'checked', 'approved', 'rejected'];

export type Kind = 'event' | 'measure' | 'place' | 'member' | 'word';

export interface Fact {
  /** Stable across refreshes. */
  id: string;
  kind: Kind;
  /** What the fact is about. */
  subject: string;
  /** The family it belongs to, such as `film` or `mountain-height`. */
  set: string;
  topic: string;
  /** A year, an amount, or [latitude, longitude]. */
  value?: number | [number, number];
  unit?: string;
  /** The year a measured amount describes. */
  year?: number;
  /** Further details a generator may use, such as an author or a country. */
  more?: Record<string, string | number>;
  /** English Wikipedia views over 60 days, in thousands. */
  fame?: number;
  source: SourceId;
  /** The publisher, when `source` covers many. */
  by?: string;
  url?: string;
  /** A second page that confirms the fact. */
  confirm?: string;
  license: string;
  /** The day it was last checked, as YYYY-MM-DD. */
  checked: string;
  /** 1 is easy and 3 is hard. */
  level: number;
  review: Review;
  /** The game whose built-in puzzles already use it. */
  used?: string;
  /** What that game shows players, in its own fields. */
  text?: Record<string, string>;
}

export const wikidataUrl = (q: string) => `https://www.wikidata.org/wiki/${q}`;
export const wikipediaUrl = (title: string) =>
  `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_')).replace(/%2C/g, ',').replace(/%3A/g, ':')}`;

export const slug = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);

export const creditOf = (f: Fact) => f.by ?? SOURCES[f.source].name;

type Given = Omit<Fact, 'license' | 'review'> & Partial<Pick<Fact, 'license' | 'review'>>;

export function fact(g: Given): Fact {
  const f: Fact = {
    ...g,
    license: g.license ?? SOURCES[g.source].license,
    review: g.review ?? 'checked',
  };
  for (const k of Object.keys(f) as (keyof Fact)[]) if (f[k] === undefined) delete f[k];
  return f;
}

/** Why a fact can't be kept, or null. */
export function factProblem(f: Fact): string | null {
  if (!/^[a-z0-9][a-z0-9._:-]*$/i.test(f.id) || f.id.length > 100) return 'bad id';
  if (!f.subject || !f.set || !f.topic) return 'needs subject, set, and topic';
  if (!Object.hasOwn(SOURCES, f.source)) return `unknown source ${f.source}`;
  if (!f.license) return 'needs a license';
  if (!/^\d{4}-\d\d-\d\d$/.test(f.checked)) return 'needs a checked date';
  if (![1, 2, 3].includes(f.level)) return 'level is 1, 2, or 3';
  if (!REVIEWS.includes(f.review)) return `unknown review ${f.review}`;
  if (f.url !== undefined && !f.url.startsWith('https://')) return 'url must be https';
  if (f.review === 'checked' && !f.url && f.source !== 'arithmetic')
    return 'a checked fact needs a url';
  if (f.source === 'published' && !f.by) return 'a published figure names its publisher';
  if (f.kind === 'event' && !Number.isInteger(f.value)) return 'an event needs a year';
  if (f.kind === 'measure' && !(typeof f.value === 'number' && Number.isFinite(f.value) && f.unit))
    return 'a measure needs a value and a unit';
  if (
    f.kind === 'place' &&
    !(Array.isArray(f.value) && Math.abs(f.value[0]) <= 90 && Math.abs(f.value[1]) <= 180)
  )
    return 'a place needs latitude and longitude';
  return null;
}

/** Difficulty from fame within a set: the best known quarter is easy and about a third is hard. */
export function grade<T extends { fame?: number; level: number }>(list: T[]): T[] {
  const sorted = list.slice().sort((a, b) => (b.fame ?? 0) - (a.fame ?? 0));
  sorted.forEach((f, i) => {
    const at = i / sorted.length;
    f.level = at < 0.25 ? 1 : at < 0.65 ? 2 : 3;
  });
  return list;
}

// Storage: one file per collection and one fact per line, so diffs stay readable.

const fileOf = (name: string) => resolve(BANK, `${name}.jsonl`);

export const collections = () =>
  existsSync(BANK)
    ? readdirSync(BANK)
        .filter((f) => f.endsWith('.jsonl'))
        .map((f) => f.slice(0, -6))
        .sort()
    : [];

export function readCollection(name: string): Fact[] {
  const file = fileOf(name);
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}

export function writeCollection(name: string, facts: Fact[]) {
  for (const f of facts) {
    const bad = factProblem(f);
    if (bad) throw new Error(`${name}/${f.id}: ${bad}`);
  }
  const file = fileOf(name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, facts.map((f) => `${JSON.stringify(f)}\n`).join(''));
}

/** Decisions people made, by fact id: `id approved` or `id rejected why`. */
export function decisions(): Map<string, Review> {
  const file = resolve(HERE, 'review.txt');
  const out = new Map<string, Review>();
  if (!existsSync(file)) return out;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim() || line.startsWith('#')) continue;
    const [id, r] = line.trim().split(/\s+/);
    if (r !== 'approved' && r !== 'rejected') throw new Error(`review.txt: ${line}`);
    out.set(id, r);
  }
  return out;
}

/** Every fact of the given collections, with people's decisions applied. */
export function withDecisions(facts: Fact[]): Fact[] {
  const said = decisions();
  const seen = new Set<string>();
  return facts.map((f) => {
    if (seen.has(f.id)) throw new Error(`Fact ${f.id} appears twice`);
    seen.add(f.id);
    const r = said.get(f.id);
    return r ? { ...f, review: r } : f;
  });
}

export const stored = () => collections().flatMap(readCollection);

/** Today, as facts record it. */
export const today = () => new Date().toISOString().slice(0, 10);

/** Facts a new batch may use. */
export const usable = (f: Fact) => !f.used && (f.review === 'checked' || f.review === 'approved');
