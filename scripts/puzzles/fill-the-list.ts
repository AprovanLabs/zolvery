// Builds the lists of Fill the List from the reviewed lists in
// trivia/lists.txt and the facts in trivia/facts.ts.
// `pnpm puzzles fill-the-list` reports what it would write; `--yes` writes it.
import { readFileSync } from 'node:fs';
import { judge, type List, readList } from '../../games/fill-the-list/list';
import { entryName, typedKey } from '../../packages/kit/src/play/typed';
import {
  type Country,
  countries,
  country,
  type Element,
  elements,
  perhaps,
  type State,
  state,
  states,
  tagged,
} from './trivia/facts';
import { emit, HERE, seed } from './trivia/source';

const lists: (List & { family: string })[] = [];
const NUM =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen'.split(
    ' ',
  );

function readWritten() {
  let cur: (List & { family: string }) | null = null;
  const split = (s: string) =>
    s
      .split(';')
      .map((x) => x.trim())
      .filter(Boolean);
  const entry = (s: string) => s.split('/').join('|');
  for (const raw of readFileSync(`${HERE}/lists.txt`, 'utf8').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#')) {
      const f = line
        .slice(1)
        .split('|')
        .map((x) => x.trim());
      if (f.length < 2) continue;
      const ranked = f[1].startsWith('*');
      const clues = f[1].startsWith('?');
      cur = {
        title: f[1].replace(/^[*?]/, ''),
        topic: f[0],
        ...(f[2] ? { note: f[2] } : {}),
        ...(ranked ? { ranked } : {}),
        ...(clues ? { clues } : {}),
        items: [],
        family: f[0],
      };
      lists.push(cur);
    } else if (!cur) throw new Error(line);
    else if (line.startsWith('~')) cur.close = split(line.slice(1)).map(entry);
    else if (line.startsWith('!')) cur.others = split(line.slice(1)).map(entry).join(';');
    else {
      const parts = split(line).map((x) => x.split('='));
      cur.items = parts.map((p) => entry(p[0]));
      if (parts.every((p) => p[1])) cur.facts = parts.map((p) => p[1]);
    }
  }
}
readWritten();

// Countries
const SHARED: Record<string, string> = { COD: 'Congo', COG: 'Congo', KOR: 'Korea', PRK: 'Korea' };
const cEntry = (c: Country) => (SHARED[c.id] ? `${c.entry}|${SHARED[c.id]}` : c.entry);
const othersOf = (all: string[], used: string[]) => {
  const taken = new Set(used.flatMap((e) => e.split('|').map(typedKey)));
  return all
    .map((e) =>
      e
        .split('|')
        .filter((n) => !taken.has(typedKey(n)))
        .join('|'),
    )
    .filter(Boolean)
    .join(';');
};
const people = (n: number) =>
  n >= 1e9
    ? `${(n / 1e9).toFixed(2)} billion`
    : n >= 1e7
      ? `${Math.round(n / 1e6)} million`
      : n >= 1e6
        ? `${(n / 1e6).toFixed(1)} million`
        : `${Math.round(n / 1e3)},000`;
const area = (n: number) =>
  n >= 1e6
    ? `${(n / 1e6).toFixed(2)} million km²`
    : n >= 1000
      ? `${Math.round(n / 1000).toLocaleString('en-US')},000 km²`
      : `${Math.round(n)} km²`;
const YEAR = Math.max(...countries.map((c) => c.year));

function addCountries(
  title: string,
  items: Country[],
  o: {
    close?: Country[];
    facts?: (c: Country) => string;
    ranked?: boolean;
    note?: string;
    family?: string;
    topic?: string;
  } = {},
) {
  const it = items.map(cEntry);
  const close = (o.close ?? []).filter((c) => !items.includes(c)).map(cEntry);
  lists.push({
    title: title.replace('#', NUM[items.length]),
    topic: o.topic ?? 'Geography',
    ...(o.note ? { note: o.note } : {}),
    ...(o.ranked ? { ranked: true } : {}),
    items: it,
    ...(o.facts ? { facts: items.map(o.facts) } : {}),
    ...(close.length ? { close } : {}),
    others: othersOf(
      countries.map((c) => c.entry),
      [...it, ...close],
    ),
    family: o.family ?? 'countries',
  });
}
const byName = <T extends { name: string }>(l: T[]) =>
  l.slice().sort((a, b) => a.name.localeCompare(b.name, 'en'));
const ids = (s: string) => s.split(' ').map(country);

function group(tag: string, title: string, note?: string, topic?: string) {
  addCountries(title, byName(tagged(tag)), { close: perhaps(tag), note, topic });
}
function top(
  title: string,
  pool: Country[],
  by: 'area' | 'population',
  n = 10,
  extra: Country[] = [],
) {
  const sorted = pool.slice().sort((a, b) => b[by] - a[by]);
  addCountries(title, sorted.slice(0, n), {
    close: [...sorted.slice(n, n + 4), ...extra],
    ranked: true,
    facts: (c) => (by === 'area' ? area(c.area) : people(c.population)),
    note:
      by === 'area'
        ? 'By total area. The next few cost no miss.'
        : `World Bank, ${YEAR}. The next few cost no miss.`,
    family: `top-${by}`,
  });
}
const inC = (k: string) => countries.filter((c) => c.continent === k);
// France's total area includes land overseas.
const europe = inC('Europe')
  .filter((c) => c.id !== 'RUS')
  .map((c) => (c.id === 'FRA' ? { ...c, area: 551695 } : c));
const europeMaybe = ['TUR', 'KAZ', 'GEO', 'AZE', 'ARM'].map(country);

top('The # most populous countries', countries, 'population');
top('The # largest countries by area', countries, 'area');
top('The # most populous countries in Africa', inC('Africa'), 'population');
top('The # largest countries in Africa', inC('Africa'), 'area');
top('The # most populous countries in Asia', inC('Asia'), 'population', 10, ids('RUS'));
top('The # largest countries in Asia', inC('Asia'), 'area', 8, ids('RUS'));
top('The # most populous countries in Europe', inC('Europe'), 'population', 10, europeMaybe);
top('The # largest countries in Europe after Russia', europe, 'area', 8, [
  ...europeMaybe,
  country('RUS'),
]);
top('The # most populous countries in South America', inC('South America'), 'population', 6);
top('The # largest countries in South America', inC('South America'), 'area', 6);
top(
  'The # most populous countries in the Americas',
  [...inC('North America'), ...inC('South America')],
  'population',
  8,
);
top('The # most populous countries in the European Union', tagged('eu'), 'population', 8);
top('The # most populous Spanish-speaking countries', tagged('spanish'), 'population', 8);
top(
  'The # most populous island countries',
  [...tagged('island'), ...perhaps('island')].filter((c) => c.id !== 'AUS'),
  'population',
  6,
);

addCountries('The # countries of South America', byName(inC('South America')));
addCountries(
  'The # landlocked countries of Europe',
  byName(tagged('landlocked').filter((c) => c.continent === 'Europe')),
);
addCountries(
  'The # monarchies of Europe',
  byName(tagged('monarchy').filter((c) => c.continent === 'Europe')),
);
addCountries(
  'The # countries whose names end in -stan',
  byName(countries.filter((c) => c.name.endsWith('stan'))),
);
addCountries(
  'The # countries with four-letter names',
  byName(countries.filter((c) => c.name.length === 4)),
);
addCountries(
  'The # countries that start with I',
  byName(countries.filter((c) => c.name[0] === 'I')),
);
addCountries(
  'The # countries that start with E',
  byName(countries.filter((c) => c.name[0] === 'E')),
  { close: ids('TLS') },
);
addCountries(
  'The # countries that start with U',
  byName(countries.filter((c) => c.name[0] === 'U')),
);
addCountries(
  'The # countries of Central Asia',
  byName(countries.filter((c) => c.region === 'Central Asia')),
  { close: ids('AFG MNG AZE') },
);
addCountries('The # countries of South Asia', byName(ids('IND PAK BGD NPL BTN LKA MDV')), {
  close: ids('AFG MMR IRN'),
});
addCountries('The # countries of Southeast Asia', byName(tagged('asean')));
addCountries('The # countries of North Africa', byName(ids('MAR DZA TUN LBY EGY SDN')), {
  close: ids('MRT'),
});
group('centralam', 'The # countries of Central America');
group('nordic', 'The # Nordic countries');
group('soviet', 'The # countries that were part of the Soviet Union', undefined, 'History');
group('equator', 'The # countries the equator crosses');
group('danube', 'The # countries on the Danube');
group('alps', 'The # Alpine countries');
group('andes', 'The # countries of the Andes');
group('sahara', 'The # countries in the Sahara');
group(
  'portuguese',
  'The # Portuguese-speaking countries',
  'Countries where Portuguese is an official language',
);
group(
  'german',
  'The # German-speaking countries',
  'Countries where German is an official language',
);
group('baltic', 'The # countries on the Baltic Sea');
group('blacksea', 'The # countries on the Black Sea');
group('northsea', 'The # countries on the North Sea');
group('persiangulf', 'The # countries on the Persian Gulf');
group('rhine', 'The # countries on the Rhine');
group('himalaya', 'The # countries of the Himalayas');
group('arctic', 'The # Arctic countries', 'Members of the Arctic Council');
group('g7', 'The # members of the G7');

const the = (n: string) => (/^(United|Netherlands|DR )/.test(n) ? `the ${n}` : n);
for (const id of 'DEU FRA AUT BRA CHN RUS TUR ITA POL HUN UKR SAU ZAF'.split(' ')) {
  const c = country(id);
  const close = countries.filter((o) => c.maybe.has(`near:${o.id}`));
  addCountries(`The # countries that border ${the(c.name)}`, byName(c.near.map(country)), {
    close,
    family: 'borders',
    note:
      id === 'FRA'
        ? 'In mainland Europe. Overseas borders cost no miss.'
        : id === 'BRA'
          ? 'Not counting French Guiana'
          : 'Land borders',
  });
}

// Capitals
const capEntry = (c: Country) => [c.capital, ...c.capitals].join('|');
function capitals(title: string, list: Country[]) {
  const items = list.map(capEntry);
  lists.push({
    title: title.replace('#', NUM[list.length]),
    topic: 'Capitals',
    items,
    facts: list.map((c) => c.name),
    clues: true,
    others: othersOf(countries.map(capEntry), items),
    family: 'capitals',
  });
}
capitals(
  'The capitals of the # largest countries in Europe after Russia',
  europe
    .slice()
    .sort((a, b) => b.area - a.area)
    .slice(0, 8),
);
capitals('The capitals of the # Nordic countries', tagged('nordic'));
capitals('The capitals of the # countries of South America', byName(inC('South America')));
capitals('The capitals of the # countries of Central America', byName(tagged('centralam')));
capitals("The capitals of Germany's # neighbors", byName(country('DEU').near.map(country)));
capitals(
  'The capitals of the # most populous countries in Asia',
  inC('Asia')
    .sort((a, b) => b.population - a.population)
    .slice(0, 10),
);
capitals('The capitals of the # G7 countries', tagged('g7'));

// US states
function addStates(
  title: string,
  items: State[],
  o: {
    close?: State[];
    facts?: (s: State) => string;
    ranked?: boolean;
    note?: string;
    family?: string;
  } = {},
) {
  const it = items.map((s) => s.entry);
  const close = (o.close ?? []).filter((s) => !items.includes(s)).map((s) => s.entry);
  lists.push({
    title: title.replace('#', NUM[items.length]),
    topic: 'US states',
    ...(o.note ? { note: o.note } : {}),
    ...(o.ranked ? { ranked: true } : {}),
    items: it,
    ...(o.facts ? { facts: items.map(o.facts) } : {}),
    ...(close.length ? { close } : {}),
    others: othersOf(
      states.map((s) => s.entry),
      [...it, ...close],
    ),
    family: o.family ?? 'states',
  });
}
const us = (t: string) => byName(states.filter((s) => s.tags.has(t)));
const usMaybe = (t: string) => states.filter((s) => s.maybe.has(t));
function usTop(title: string, by: 'area' | 'population', low = false, n = 10) {
  const sorted = states.slice().sort((a, b) => (low ? a[by] - b[by] : b[by] - a[by]));
  addStates(title, sorted.slice(0, n), {
    close: sorted.slice(n, n + 3),
    ranked: true,
    facts: (s) => (by === 'area' ? area(s.area) : people(s.population)),
    note: by === 'area' ? 'By total area' : '2020 census',
  });
}
usTop('The # most populous US states', 'population');
usTop('The # least populous US states', 'population', true, 8);
usTop('The # largest US states by area', 'area');
usTop('The # smallest US states by area', 'area', true, 8);
addStates('The # original US colonies', us('colony'));
addStates('The # states on the Mississippi River', us('mississippi'));
addStates('The # states on the Great Lakes', us('lakes'));
addStates(
  'The # states that border Canada',
  us('canada').filter((s) => !['OH', 'PA'].includes(s.id)),
  { close: ['OH', 'PA'].map(state), note: 'Land borders. Water borders cost no miss.' },
);
addStates('The # states on the Pacific', us('pacific'));
addStates('The # states on the Gulf of Mexico', us('gulf'));
addStates('The # states on the Atlantic coast', us('atlantic'), { close: usMaybe('atlantic') });
addStates('The # states of the Midwest', us('Midwest'), {
  close: usMaybe('Midwest'),
  note: 'As the Census Bureau defines it',
});
addStates('The # states of the West', us('West'), {
  close: usMaybe('West'),
  note: 'As the Census Bureau defines it',
});
addStates('The # states that start with M', byName(states.filter((s) => s.name[0] === 'M')));
addStates('The # states that start with N', byName(states.filter((s) => s.name[0] === 'N')));
addStates(
  'The # states that start with I or O',
  byName(states.filter((s) => /^[IO]/.test(s.name))),
);
addStates('The # states with two-word names', byName(states.filter((s) => s.name.includes(' '))));
const joined = states
  .slice()
  .sort((a, b) => (a.joined < b.joined ? -1 : a.joined > b.joined ? 1 : 0));
addStates('The last # states to join the US', joined.slice(-8).reverse(), {
  close: joined.slice(-11, -8),
  ranked: true,
  facts: (s) => s.joined.slice(0, 4),
  note: 'Newest first',
});
for (const id of ['TN', 'MO', 'KY', 'CO', 'PA']) {
  const s = state(id);
  addStates(`The # states that border ${s.name}`, byName(s.near.map(state)), {
    close: states.filter((o) => s.maybe.has(`near:${o.id}`)),
    family: 'usborders',
  });
}
function usCapitals(title: string, list: State[]) {
  const items = list.map((s) => s.capital);
  lists.push({
    title,
    topic: 'Capitals',
    items,
    facts: list.map((s) => s.name),
    clues: true,
    others: othersOf(
      states.map((s) => s.capital),
      items,
    ),
    family: 'capitals',
  });
}
usCapitals('The capitals of the New England states', us('newengland'));
usCapitals('The capitals of the Pacific states', us('pacific'));
usCapitals(
  'The capitals of the ten most populous states',
  states
    .slice()
    .sort((a, b) => b.population - a.population)
    .slice(0, 10),
);

// Elements
function addElements(title: string, items: Element[], close: Element[] = [], note?: string) {
  const it = items.map((e) => e.entry);
  const cl = close.map((e) => e.entry);
  lists.push({
    title: title.replace('#', NUM[items.length]),
    topic: 'Science',
    ...(note ? { note } : {}),
    items: it,
    facts: items.map((e) => `${e.symbol} · ${e.n}`),
    ...(cl.length ? { close: cl } : {}),
    others: othersOf(
      elements.map((e) => e.entry),
      [...it, ...cl],
    ),
    family: 'elements',
  });
}
const el = (t: string) => elements.filter((e) => e.tags.has(t));
const elMaybe = (t: string) => elements.filter((e) => e.maybe.has(t));
addElements(
  'The first ten elements of the periodic table',
  elements.slice(0, 10),
  elements.slice(10, 12),
);
addElements('Elements 11 to 20 of the periodic table', elements.slice(10, 20), [
  elements[9],
  elements[20],
]);
addElements('The # elements that are gases at room temperature', el('gas'));
addElements(
  'The # elements with one-letter symbols',
  elements.filter((e) => e.symbol.length === 1),
);
addElements(
  'The # elements whose symbols start with a different letter',
  el('latin'),
  [],
  'Such as Fe for iron',
);
addElements('The # halogens', el('halogen'), elMaybe('halogen'));
addElements(
  'The # metals known since ancient times',
  el('ancient').filter((e) => e.n > 20),
  elMaybe('ancient'),
);

// Check every list.
const titles = new Set<string>();
for (const l of lists) {
  const { family: _, ...clean } = l;
  try {
    readList(clean);
  } catch (e) {
    throw new Error(`${l.title} (${l.items.length}): ${(e as Error).message}`);
  }
  if (titles.has(l.title)) throw new Error(`Twice: ${l.title}`);
  titles.add(l.title);
  if (/undefined|#/.test(l.title)) throw new Error(l.title);
  l.items.forEach((e, i) => {
    const j = judge(l, entryName(e), []);
    if (j.kind !== 'hit' || j.i !== i) throw new Error(`${l.title}: ${e}`);
  });
  for (const c of l.close ?? [])
    if (judge(l, entryName(c), []).kind !== 'close') throw new Error(`${l.title}: close ${c}`);
}

// Spread families out.
const random = await seed('fill-the-list');
const pool = random.shuffle(lists);
const out: typeof lists = [];
while (pool.length) {
  const recent = out.slice(-6);
  let best = 0;
  let low = Infinity;
  pool.forEach((l, i) => {
    const left = pool.filter((p) => p.family === l.family).length;
    const w =
      recent.filter((r) => r.family === l.family).length * 10 +
      recent.slice(-2).filter((r) => r.topic === l.topic).length * 6 -
      left / 4 +
      i / 1000;
    if (w < low) {
      low = w;
      best = i;
    }
  });
  out.push(pool.splice(best, 1)[0]);
}
const files: Record<string, List> = {};
out.forEach(({ family: _, ...l }, i) => {
  files[String(i).padStart(3, '0')] = l;
});
if (process.argv.includes('--show'))
  for (const l of lists) console.log(`${l.title}: ${l.items.map(entryName).join(', ')}`);
emit('fill-the-list', files);
