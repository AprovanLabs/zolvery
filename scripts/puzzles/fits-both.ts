// Generates Fits Both grids from the reviewed facts in trivia/facts.ts.
// `pnpm puzzles fits-both` reports what it would write; `--yes` writes it.
import type { Random } from 'zolvery';
import { fill, type Grid, readGrid } from '../../games/fits-both/grid';
import { typedKey } from '../../packages/kit/src/play/typed';
import { countries, country, elements, state, states } from './trivia/facts';
import { emit, seed } from './trivia/source';

interface Item {
  name: string;
  entry: string;
  fame: number;
  tags: Set<string>;
  maybe: Set<string>;
}
/** 2 fits, 1 is arguable, 0 doesn't. */
type Fit = 0 | 1 | 2;
interface Clue<T> {
  text: string;
  group: string;
  fit: (t: T) => Fit;
}

const yes = (b: boolean): Fit => (b ? 2 : 0);
const tag =
  (t: string) =>
  (i: Item): Fit =>
    i.tags.has(t) ? 2 : i.maybe.has(t) ? 1 : 0;
const not =
  (t: string) =>
  (i: Item): Fit =>
    i.maybe.has(t) ? 1 : i.tags.has(t) ? 0 : 2;
/** Above `at`, arguable within `margin` of it. */
const over = (v: number, at: number, margin = 0.1): Fit =>
  Math.abs(v - at) <= at * margin ? 1 : yes(v > at);
const under = (v: number, at: number, margin = 0.1): Fit => {
  const f = over(v, at, margin);
  return f === 1 ? 1 : f ? 0 : 2;
};
const letters = (s: string) => typedKey(s);
const clue = <T>(group: string, text: string, fit: (t: T) => Fit): Clue<T> => ({
  group,
  text,
  fit,
});

/** Other names players may spell by. */
const OTHER: Record<string, string[]> = {
  'United States': ['USA', 'America', 'United States of America'],
  'United Kingdom': ['UK', 'Britain', 'Great Britain'],
  'United Arab Emirates': ['UAE'],
  'DR Congo': ['Congo', 'Democratic Republic of the Congo'],
  'Republic of the Congo': ['Congo'],
  Czechia: ['Czech Republic'],
  'Ivory Coast': ["Cote d'Ivoire"],
  'Timor-Leste': ['East Timor'],
  Myanmar: ['Burma'],
  Eswatini: ['Swaziland'],
  'Cape Verde': ['Cabo Verde'],
  'North Macedonia': ['Macedonia'],
  Netherlands: ['Holland'],
  'Vatican City': ['Vatican'],
  'Bosnia and Herzegovina': ['Bosnia'],
  Aluminum: ['Aluminium'],
  Cesium: ['Caesium'],
};
const spelled =
  (test: (name: string) => boolean) =>
  (i: Item): Fit => {
    const main = test(i.name);
    return (OTHER[i.name] ?? []).some((o) => test(o) !== main) ? 1 : yes(main);
  };
const words = spelled((n) => /[\s-]/.test(n));

function spelling<T extends Item>(opts: {
  start: string;
  has: string;
  end: string;
  short: number;
  long: number;
}) {
  const out: Clue<T>[] = [];
  const add = (group: string, text: string, test: (k: string) => boolean) =>
    out.push(
      clue(
        group,
        text,
        spelled((n) => test(letters(n))),
      ),
    );
  for (const l of opts.start) add('start', `Starts with ${l.toUpperCase()}`, (k) => k[0] === l);
  for (const l of opts.has) add('has', `Has the letter ${l.toUpperCase()}`, (k) => k.includes(l));
  for (const l of opts.end) add('end', `Ends in ${l.toUpperCase()}`, (k) => k.endsWith(l));
  add('length', `${opts.short} letters or fewer`, (k) => k.length <= opts.short);
  add('length', `${opts.long} letters or more`, (k) => k.length >= opts.long);
  return out;
}

type C = (typeof countries)[number];
const the = (n: string) =>
  /^(United|Netherlands|Philippines|Bahamas|Gambia|Republic|Central African|Czech|Dominican|Solomon|Marshall|Maldives|DR )/.test(
    n,
  )
    ? `the ${n}`
    : n;
const borders =
  (id: string) =>
  (c: { near: string[]; maybe: Set<string> }): Fit =>
    c.near.includes(id) ? 2 : c.maybe.has(`near:${id}`) ? 1 : 0;

const countryClues: Clue<C>[] = [
  ...['Africa', 'Asia', 'Europe', 'South America', 'North America', 'Oceania'].map((c) =>
    clue('where', `In ${c}`, tag(c)),
  ),
  clue('where', 'In the Caribbean', tag('caribbean')),
  clue('where', 'In the Middle East', tag('mideast')),
  clue('where', 'In the Balkans', tag('balkan')),
  clue('where', 'In Southeast Asia', (c) => yes(c.region === 'South-Eastern Asia')),
  clue('coast', 'Landlocked', tag('landlocked')),
  clue('coast', 'Has a coastline', not('landlocked')),
  clue('coast', 'Island country', tag('island')),
  clue('coast', 'On the Mediterranean', tag('mediterranean')),
  clue('coast', 'On the Atlantic', tag('atlantic')),
  clue('coast', 'On the Pacific', tag('pacific')),
  clue('coast', 'On the Indian Ocean', tag('indian')),
  clue('coast', 'On the Baltic Sea', tag('baltic')),
  clue('land', 'In the Sahara', tag('sahara')),
  clue('land', 'In the Alps', tag('alps')),
  clue('land', 'In the Andes', tag('andes')),
  clue('land', 'On the Danube', tag('danube')),
  clue('land', 'Crossed by the equator', tag('equator')),
  clue('land', 'Mostly south of the equator', (c) =>
    Math.abs(c.at[1]) < 6 ? 1 : yes(c.at[1] < 0),
  ),
  clue('lang', 'Spanish-speaking', tag('spanish')),
  clue('lang', 'French-speaking', tag('french')),
  clue('lang', 'English-speaking', tag('english')),
  clue('lang', 'Arabic-speaking', tag('arabic')),
  clue('lang', 'Portuguese-speaking', tag('portuguese')),
  clue('lang', 'German-speaking', tag('german')),
  clue('group', 'In the European Union', tag('eu')),
  clue('group', 'Uses the euro', tag('euro')),
  clue('group', 'Has a monarchy', tag('monarchy')),
  clue('group', 'Once in the Soviet Union', tag('soviet')),
  clue('group', 'In the G20', tag('g20')),
  clue('road', 'Drives on the left', tag('left')),
  clue('sport', "Won the men's World Cup", tag('worldcup')),
  clue('sport', 'Hosted the Summer Olympics', tag('olympics')),
  clue('people', 'Over 50 million people', (c) => over(c.population, 50e6)),
  clue('people', 'Over 100 million people', (c) => over(c.population, 100e6)),
  clue('people', 'Under 10 million people', (c) => under(c.population, 10e6)),
  clue('area', 'Larger than France', (c) => (c.id === 'FRA' ? 0 : over(c.area, 600000, 0.12))),
  clue('area', 'Smaller than Italy', (c) => (c.id === 'ITA' ? 0 : under(c.area, 302068, 0.08))),
  clue('count', 'Borders 6 or more countries', (c) =>
    c.near.length >= 6 ? 2 : c.near.length >= 5 ? 1 : 0,
  ),
  clue('count', 'Borders just one country', (c) =>
    [...c.maybe].some((t) => t.startsWith('near:')) && c.near.length <= 1
      ? 1
      : yes(c.near.length === 1),
  ),
  ...['DEU', 'FRA', 'CHN', 'RUS', 'BRA', 'IND', 'AUT', 'ITA', 'TUR', 'IRN', 'ZAF'].map((id) =>
    clue<C>('near', `Borders ${the(country(id).name)}`, borders(id)),
  ),
  ...spelling<C>({ start: 'abcgimpst', has: 'kuvz', end: 'ano', short: 5, long: 10 }),
  clue('length', 'Two or more words', words),
];

type S = (typeof states)[number];
const year = (s: S) => Number(s.joined.slice(0, 4));
const side = (s: S, west: boolean): Fit =>
  s.id === 'MN' || s.id === 'LA'
    ? 1
    : yes(['IA', 'MO', 'AR'].includes(s.id) || (!s.tags.has('mississippi') && s.at[0] < -91)) ===
        (west ? 2 : 0)
      ? 2
      : 0;
const stateClues: Clue<S>[] = [
  clue('where', 'In the Northeast', tag('Northeast')),
  clue('where', 'In the Midwest', tag('Midwest')),
  clue('where', 'In the South', tag('South')),
  clue('where', 'In the West', tag('West')),
  clue('where', 'In New England', tag('newengland')),
  clue('where', 'West of the Mississippi', (s) => side(s, true)),
  clue('where', 'East of the Mississippi', (s) => side(s, false)),
  clue('water', 'On the Atlantic', tag('atlantic')),
  clue('water', 'On the Pacific', tag('pacific')),
  clue('water', 'On the Gulf of Mexico', tag('gulf')),
  clue('water', 'On a Great Lake', tag('lakes')),
  clue('water', 'On the Mississippi River', tag('mississippi')),
  clue('water', 'On the Missouri River', tag('missouri')),
  clue('water', 'On the Ohio River', tag('ohio')),
  clue('water', 'Has an ocean coast', (s) =>
    ['atlantic', 'pacific', 'gulf'].some((t) => s.tags.has(t))
      ? 2
      : s.maybe.has('atlantic')
        ? 1
        : 0,
  ),
  clue('water', 'No ocean coast', (s) =>
    ['atlantic', 'pacific', 'gulf'].some((t) => s.tags.has(t))
      ? 0
      : s.maybe.has('atlantic')
        ? 1
        : 2,
  ),
  clue('land', 'In the Rocky Mountains', tag('rockies')),
  clue('land', 'In the Great Plains', tag('plains')),
  clue('near', 'Borders Canada', tag('canada')),
  clue('near', 'Borders Mexico', tag('mexico')),
  ...['TN', 'MO', 'KY', 'CO', 'PA', 'NE'].map((id) =>
    clue<S>('near', `Borders ${state(id).name}`, borders(id)),
  ),
  clue('count', 'Borders 6 or more states', (s) => {
    const extra = [...s.maybe].filter((t) => t.startsWith('near:')).length;
    return s.near.length >= 6 ? 2 : s.near.length + extra >= 6 ? 1 : 0;
  }),
  clue('when', 'One of the 13 colonies', tag('colony')),
  clue('when', 'Became a state before 1800', (s) => yes(year(s) < 1800)),
  clue('when', 'Became a state 1800–1849', (s) => yes(year(s) >= 1800 && year(s) < 1850)),
  clue('when', 'Became a state after 1850', (s) => (year(s) === 1850 ? 1 : yes(year(s) > 1850))),
  clue('people', 'Over 8 million people', (s) => over(s.population, 8e6)),
  clue('people', 'Under 3 million people', (s) => under(s.population, 3e6)),
  clue('area', 'Larger than Colorado', (s) => (s.id === 'CO' ? 0 : over(s.area, 269837, 0.06))),
  clue('area', 'Smaller than Ohio', (s) => (s.id === 'OH' ? 0 : under(s.area, 116096, 0.06))),
  ...spelling<S>({ start: 'mnw', has: 'kwy', end: 'ao', short: 6, long: 10 }),
  clue('length', 'Two words', (s) => yes(s.name.includes(' '))),
];

type E = (typeof elements)[number];
const elementClues: Clue<E>[] = [
  clue('family', 'Noble gas', tag('noble')),
  clue('family', 'Halogen', tag('halogen')),
  clue('family', 'Alkali metal', tag('alkali')),
  clue('family', 'Alkaline earth metal', tag('alkaline')),
  clue('family', 'Transition metal', tag('transition')),
  clue('family', 'Metalloid', tag('metalloid')),
  clue('family', 'Nonmetal', tag('nonmetal')),
  clue('family', 'Metal', (e) =>
    e.tags.has('metalloid') || e.maybe.has('metalloid') || e.n > 103
      ? 1
      : yes(!e.tags.has('nonmetal')),
  ),
  clue('phase', 'Gas at room temperature', tag('gas')),
  clue('phase', 'Solid at room temperature', (e) =>
    e.n > 100 || e.maybe.has('liquid') ? 1 : yes(!e.tags.has('gas') && !e.tags.has('liquid')),
  ),
  clue('radio', 'Radioactive', tag('radioactive')),
  clue('radio', 'Made in a lab', tag('synthetic')),
  clue('radio', 'Known since ancient times', tag('ancient')),
  clue('named', 'Named after a person', tag('person')),
  clue('named', 'Named after a place', tag('place')),
  clue('named', 'Named for a planet or moon', tag('sky')),
  clue('named', 'Named from mythology', tag('myth')),
  clue('symbol', 'One-letter symbol', (e) => yes(e.symbol.length === 1)),
  clue('symbol', "Symbol's first letter differs", tag('latin')),
  clue('symbol', 'Symbol starts with C', (e) => yes(e.symbol[0] === 'C')),
  clue('symbol', 'Symbol starts with S', (e) => yes(e.symbol[0] === 'S')),
  clue('row', 'In the top two rows', (e) => yes(e.period <= 2)),
  clue('row', 'In row 3 of the table', (e) => yes(e.period === 3)),
  clue('row', 'In row 4 of the table', (e) => yes(e.period === 4)),
  clue('row', 'Atomic number over 50', (e) => yes(e.n > 50)),
  clue('row', 'Atomic number under 20', (e) => yes(e.n < 20)),
  clue('row', 'Even atomic number', (e) => yes(e.n % 2 === 0)),
  clue(
    'end',
    'Ends in -ium',
    spelled((n) => n.endsWith('ium')),
  ),
  clue(
    'end',
    "Doesn't end in -ium",
    spelled((n) => !n.endsWith('ium')),
  ),
  ...spelling<E>({ start: 'cmst', has: 'gpx', end: '', short: 5, long: 9 }),
];

interface Topic<T extends Item> {
  key: string;
  title: string;
  kind: string;
  items: T[];
  clues: Clue<T>[];
  count: number;
  /** Fewest answers and fewest well-known answers in a square. */
  least: number;
  known: number;
  /** Squares that need a famous answer. */
  famous: number;
}

const SPELL = new Set(['start', 'has', 'end', 'length']);

function generate<T extends Item>(t: Topic<T>, random: Random): Grid[] {
  const items = t.items
    .map((it, i) => ({ it, i }))
    .sort((a, b) => b.it.fame - a.it.fame || a.i - b.i)
    .map((x) => x.it);
  const table = t.clues.map((c) => items.map(c.fit));
  const used = t.clues.map(() => 0);
  const seenPairs = new Map<string, number>();
  const pairKey = (a: number, b: number) => (a < b ? `${a}.${b}` : `${b}.${a}`);
  const out: Grid[] = [];
  const cap = Math.ceil((t.count * 6) / t.clues.length) * 2;
  interface Cell {
    fit: number[];
    extra: number[];
    famous: boolean;
  }
  const memo = new Map<string, Cell | null>();
  const cellOf = (r: number, c: number): Cell | null => {
    const k = pairKey(r, c);
    if (memo.has(k)) return memo.get(k)!;
    const fit: number[] = [];
    const extra: number[] = [];
    for (let i = 0; i < items.length; i++) {
      const f = Math.min(table[r][i], table[c][i]);
      if (f === 2) fit.push(i);
      else if (f === 1) extra.push(i);
    }
    const known = fit.filter((i) => items[i].fame >= 2).length;
    const good = fit.length >= t.least && known >= t.known && fit.length <= items.length * 0.4;
    const cell = good ? { fit, extra, famous: items[fit[0]].fame === 3 } : null;
    memo.set(k, cell);
    return cell;
  };
  const clash = (pick: number[], i: number) => {
    const g = t.clues[i].group;
    return (
      pick.some((p) => t.clues[p].group === g) ||
      (SPELL.has(g) && pick.filter((p) => SPELL.has(t.clues[p].group)).length >= 2)
    );
  };

  for (let tries = 0; out.length < t.count; tries++) {
    if (tries > 100000) throw new Error(`Only ${out.length} ${t.key} grids`);
    const order = t.clues
      .map((_, i) => ({ i, w: random.next() * (2 + used[i]) }))
      .sort((a, b) => a.w - b.w)
      .map((x) => x.i)
      .filter((i) => used[i] < cap);
    const open = (r: number, c: number) =>
      (seenPairs.get(pairKey(r, c)) ?? 0) < 4 && cellOf(r, c) !== null;
    const pick: number[] = [order[0]];
    const cols: number[] = [];
    for (const i of order)
      if (cols.length < 3 && !clash(pick, i) && open(pick[0], i)) {
        cols.push(i);
        pick.push(i);
      }
    if (cols.length < 3) continue;
    const rows = [pick[0]];
    for (const i of order)
      if (rows.length < 3 && !clash(pick, i) && cols.every((c) => open(i, c))) {
        rows.push(i);
        pick.push(i);
      }
    if (rows.length < 3) continue;
    const all = rows.flatMap((r) => cols.map((c) => cellOf(r, c)!));
    if (all.filter((c) => c.famous).length < t.famous) continue;
    const cells = all.map((c) => c.fit);
    const also = all.map((c) => c.extra);
    const knownOnly = cells.map((c) => c.filter((i) => items[i].fame >= 2));
    if (!fill(knownOnly)) continue;
    for (const i of pick) used[i]++;
    for (const r of rows)
      for (const c of cols) seenPairs.set(pairKey(r, c), (seenPairs.get(pairKey(r, c)) ?? 0) + 1);
    out.push(
      readGrid({
        kind: t.kind,
        title: t.title,
        rows: rows.map((i) => t.clues[i].text),
        cols: cols.map((i) => t.clues[i].text),
        answers: items.map((i) => i.entry),
        cells,
        ...(also.some((a) => a.length) ? { also } : {}),
      }),
    );
  }
  return out;
}

const random = await seed('fits-both');
const world = generate(
  {
    key: 'countries',
    title: 'Countries',
    kind: 'country',
    items: countries,
    clues: countryClues,
    count: 120,
    least: 3,
    known: 2,
    famous: 7,
  },
  random,
);
const us = generate(
  {
    key: 'states',
    title: 'US states',
    kind: 'US state',
    items: states,
    clues: stateClues,
    count: 40,
    least: 2,
    known: 2,
    famous: 7,
  },
  random,
);
const chem = generate(
  {
    key: 'elements',
    title: 'Chemical elements',
    kind: 'element',
    items: elements,
    clues: elementClues,
    count: 20,
    least: 2,
    known: 2,
    famous: 7,
  },
  random,
);

// Nine days: six of countries, two of states, one of elements.
const pattern = [world, us, world, world, chem, world, us, world, world];
const files: Record<string, Grid> = {};
const folder: Record<string, string> = {
  Countries: 'countries',
  'US states': 'states',
  'Chemical elements': 'elements',
};
for (let d = 0; d < 180; d++) {
  const g = pattern[d % 9].shift()!;
  files[`${folder[g.title]}/${String(d).padStart(3, '0')}`] = g;
}
for (const g of Object.values(files).slice(0, 5))
  console.log(
    `${g.rows.join(' / ')}  x  ${g.cols.join(' / ')}\n  ${fill(g.cells)!
      .map((i) => g.answers[i].split('|')[0])
      .join(', ')}`,
  );
emit('fits-both', files);
