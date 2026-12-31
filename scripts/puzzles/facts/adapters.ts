// Reads the collections that stay in their own files as facts, so the whole
// bank can be seen in one shape. Nothing here writes to those files.
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { atlas, REGIONS } from '../../../games/crowflight/trip';
import { readTopics } from '../../../games/either-side/rounds';
import type { Flag } from '../../../games/name-the-flag/flags';
import { sourceLines } from '../sources';
import { DERIVED } from '../trivia/derived';
import { type Fact, fact, slug, stored, wikipediaUrl, withDecisions } from './bank';
import { type Entry, entry, readLists } from './lists';
import { builtIn, gradeBy, wordFact } from './words';

/** The days these files landed. */
const LANDED = {
  'past-the-obvious': '2026-12-31',
  'either-side': '2026-12-30',
  'close-in-meaning': '2026-12-31',
  'name-the-flag': '2026-12-31',
  crowflight: '2026-12-30',
};
type Game = keyof typeof LANDED;

const WRITTEN = { source: 'zolvery', review: 'unchecked' } as const;

const read = (path: string) => readFileSync(resolve(path), 'utf8');
const from = (used: Game) => ({ used, checked: LANDED[used], level: 2 });

// ---------- Past the Obvious ----------

interface Snapshot {
  derived: Record<string, [title: string, years: number[], woman: boolean][]>;
  elements: [number, string, string][];
  stars: string[];
  about: Record<string, [number, string[]]>;
}

const bare = (t: string) => t.replace(/ \([^)]*\)$/, '');
const itemUrl = (title: string) =>
  `https://www.wikidata.org/wiki/Special:ItemByTitle/enwiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
/** Constellations the generator adds by hand. */
const ADDED_STARS = ['Aries (constellation)', 'Cancer (constellation)'];

interface Members {
  id: string;
  topic: string;
  scope: string;
  entries: Entry[];
  nowiki?: boolean;
  /** Whether an entry was read from Wikidata. */
  fetched?: (e: Entry) => boolean;
}

function members(
  l: Members,
  snap: Snapshot,
  extra?: (e: Entry) => Record<string, string | number>,
) {
  const facts = l.entries.map((e) => {
    const more: Record<string, string | number> = { of: l.scope, ...extra?.(e) };
    if (e.aliases.length) more.aliases = e.aliases.join('; ');
    if (e.tags.size) more.tags = [...e.tags].join(' ');
    if (e.maybe.size) more.maybe = [...e.maybe].join(' ');
    if (e.extra) more.extra = 1;
    if (e.years.length > 1) more.years = e.years.join(' ');
    return fact({
      id: `past-the-obvious:${l.id}:${slug(e.title) || slug(e.name)}`,
      kind: 'member',
      subject: e.name,
      set: l.id,
      topic: l.topic,
      value: e.years[0],
      more,
      ...(l.fetched?.(e)
        ? { source: 'wikidata' as const, url: itemUrl(e.title) }
        : { ...WRITTEN, url: l.nowiki ? undefined : wikipediaUrl(e.title) }),
      ...from('past-the-obvious'),
    });
  });
  return gradeBy(facts, (_, i) => {
    const e = l.entries[i];
    return l.nowiki ? -i / 100 + e.boost : (snap.about[e.title]?.[0] ?? 0) + e.boost * 0.6;
  });
}

function lists(): Fact[] {
  const snap: Snapshot = JSON.parse(read('scripts/puzzles/trivia/past-the-obvious.snapshot.json'));
  const out = readLists(read('scripts/puzzles/past-the-obvious.txt')).flatMap((l) =>
    members(l, snap),
  );
  for (const d of DERIVED) {
    const added = new Set((d.add ?? []).map(([t, y]) => `${t} ${y}`));
    const entries = (snap.derived[d.id] ?? []).map(([t, years, woman]) => {
      const e = entry(bare(t), t);
      e.years = years;
      if (woman) e.tags.add('woman');
      const m = /^([+-]*)([^=]*)(?:=(.*))?$/.exec(d.names?.[e.name] ?? '')!;
      e.boost = [...m[1]].reduce((n, c) => n + (c === '+' ? 1 : -1), 0);
      if (m[2].trim()) {
        e.aliases.push(e.name);
        e.name = m[2].trim();
      }
      if (m[3]) e.aliases.push(...m[3].split(';').map((a) => a.trim()));
      return e;
    });
    const fetched = (e: Entry) => !e.years.every((y) => added.has(`${e.title} ${y}`));
    out.push(...members({ ...d, entries, fetched }, snap));
  }
  const us: Record<string, string> = { Aluminium: 'Aluminum', Caesium: 'Cesium' };
  const numbers = new Map(snap.elements.map(([z, symbol, t]) => [t, { number: z, symbol }]));
  out.push(
    ...members(
      {
        id: 'elements',
        topic: 'Science',
        scope: 'From the periodic table',
        entries: snap.elements.map(([, , t]) => entry(us[bare(t)] ?? bare(t), t)),
        fetched: () => true,
      },
      snap,
      (e) => numbers.get(e.title)!,
    ),
    ...members(
      {
        id: 'stars',
        topic: 'Sky',
        scope: 'From the 88 official constellations',
        entries: snap.stars.map((t) => entry(bare(t), t)),
        fetched: (e) => !ADDED_STARS.includes(e.title),
      },
      snap,
    ),
  );
  return out;
}

// ---------- Either Side ----------

/** Units and scales for the game's own units. */
const UNITS: Record<string, [string, number]> = {
  m: ['m', 1],
  n: ['atomic number', 1],
  kkm: ['km²', 1000],
  mil: ['people', 1e6],
  lat: ['degrees north', 1],
};
const GROUPS: Record<string, string> = { past: 'History', culture: 'Culture', world: 'World' };

function sides(): Fact[] {
  return readTopics(read('games/either-side/facts.txt')).flatMap((t) =>
    t.facts.map(({ name, value }) => {
      const [unit, scale] = UNITS[t.unit] ?? [undefined, 1];
      return fact({
        id: `either-side:${t.id}:${slug(name)}`,
        kind: t.unit === 'year' ? 'event' : 'measure',
        subject: name,
        set: t.id,
        topic: GROUPS[t.group] ?? t.group,
        value: Math.round(value * scale * 100) / 100,
        unit,
        ...WRITTEN,
        ...from('either-side'),
        text: { topic: t.name, prompt: t.prompt, unit: t.unit },
      });
    }),
  );
}

// ---------- The rest ----------

const secrets = () =>
  builtIn().map((p) => ({
    ...wordFact(p, 'written', LANDED['close-in-meaning']),
    used: 'close-in-meaning',
  }));

/** The flags built from `name-the-flag.txt`, which alone holds only codes. */
function flags(): Fact[] {
  const aliases = new Map<string, string>();
  for (const line of sourceLines('name-the-flag')) {
    const [code, rest] = line.split('=');
    const also = rest?.split('|').slice(1) ?? [];
    if (also.length) aliases.set(code, also.join('; '));
  }
  const dir = 'games/name-the-flag/data/continents';
  return readdirSync(resolve(dir))
    .sort()
    .flatMap((file): Flag[] => JSON.parse(read(`${dir}/${file}`)))
    .map((f) => {
      const more: Record<string, string> = { code: f.code, region: f.region, art: f.art };
      const also = aliases.get(f.code);
      if (also) more.aliases = also;
      return fact({
        id: `name-the-flag:${f.code}`,
        kind: 'member',
        subject: f.name,
        set: f.continent,
        topic: 'Geography',
        more,
        source: 'published',
        by: 'flag-icons',
        license: 'MIT',
        url: `https://github.com/lipis/flag-icons/blob/v7.9.0/flags/4x3/${f.code}.svg`,
        ...from('name-the-flag'),
        level: f.level,
      });
    });
}

/** Crowflight's cities, whose locations come from Natural Earth. */
const cities = () =>
  Object.entries(atlas(read('games/crowflight/cities.txt'))).flatMap(([region, list]) =>
    list.map((c) =>
      fact({
        id: `crowflight:${region}:${slug(c.name)}`,
        kind: 'place',
        subject: c.name,
        set: region,
        topic: 'Geography',
        value: [c.lat, c.lon],
        more: { region: REGIONS[region]?.name ?? region },
        source: 'naturearth',
        url: 'https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-populated-places/',
        ...from('crowflight'),
      }),
    ),
  );

/** Facts that games keep in their own files, each marked with the game using it. */
export function adapted(): Fact[] {
  return [...lists(), ...sides(), ...secrets(), ...flags(), ...cities()];
}

/** Every fact, stored or adapted, with people's decisions applied. */
export function readBank(): Fact[] {
  return withDecisions([...stored(), ...adapted()]);
}
