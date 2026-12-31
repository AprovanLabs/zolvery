// Refreshes the snapshot of facts in scripts/puzzles/trivia/facts.json from
// Natural Earth (borders, regions), Wikidata (capitals, languages, areas,
// elements), and the World Bank (population). `pnpm puzzles trivia-facts`
// reports changes and `--yes` saves them. Review the diff, then rerun the
// generators of the games that use it.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fetchJson, HERE, sparql, stateShapes, touching, worldShapes } from './trivia/source';

const FILE = `${HERE}/facts.json`;
const ALSO = 'USA GBR NZL NLD KAZ ISR FRA FIN DNK CUB CHN AUS'.split(' ');
const SKIP = ['TWN'];

const world = await worldShapes();
const near = touching(world);
const countries = world.filter(
  (s) => (s.props.TYPE === 'Sovereign country' && !SKIP.includes(s.id)) || ALSO.includes(s.id),
);
const ids = new Set(countries.map((s) => s.id));
const values = (qs: string[]) => `VALUES ?c { ${qs.map((q) => `wd:${q}`).join(' ')} }`;

async function table(qs: string[], cols: Record<string, string>) {
  const out: Record<string, Record<string, string[]>> = {};
  for (const [name, where] of Object.entries(cols)) {
    const rows = await sparql(`SELECT ?c ?v ?vLabel WHERE { ${values(qs)} ${where} LABELS }`);
    for (const r of rows) {
      const v = /^Q\d+$/.test(r.v) ? r.vLabel : r.v;
      if (!v || v.startsWith('http')) continue;
      out[r.c] ??= {};
      const row = out[r.c];
      row[name] ??= [];
      const list = row[name];
      if (!list.includes(v)) list.push(v);
    }
  }
  return (q: string, name: string) => (out[q]?.[name] ?? []).slice().sort();
}

const area = '?c p:P2046/psn:P2046/wikibase:quantityAmount ?v';
const links = '?c wikibase:sitelinks ?v';
const km2 = (l: string[]) => l.map((v) => Math.round(Number(v) / 1e5) / 10);

const get = await table(
  countries.map((s) => s.props.WIKIDATAID),
  {
    links,
    area,
    capital: '?c wdt:P36 ?v',
    languages: '?c wdt:P37 ?v',
    drive: '?c wdt:P1622 ?v',
    currency: '?c wdt:P38 ?v',
  },
);
const bank = await fetchJson(
  'https://api.worldbank.org/v2/country/all/indicator/SP.POP.TOTL?format=json&per_page=400&mrnev=1',
);
const people = new Map<string, { value: number; date: string }>(
  bank[1].map((r: any) => [r.countryiso3code, r]),
);

const facts = {
  countries: countries
    .map(({ id, props: p }) => {
      const q = p.WIKIDATAID;
      const pop = people.get(p.ISO_A3_EH);
      return {
        id,
        name: p.NAME_EN as string,
        continent: p.CONTINENT as string,
        region: p.SUBREGION as string,
        at: [Math.round(p.LABEL_X * 10) / 10, Math.round(p.LABEL_Y * 10) / 10],
        links: Number(get(q, 'links')[0]),
        area: km2(get(q, 'area')),
        population: pop?.value ?? Number(p.POP_EST),
        year: pop ? Number(pop.date) : Number(p.POP_YEAR),
        capital: get(q, 'capital'),
        languages: get(q, 'languages'),
        drive: get(q, 'drive'),
        currency: get(q, 'currency'),
        near: [...near.get(id)!]
          .filter(([o, n]) => ids.has(o) && n >= 2)
          .map(([o]) => o)
          .sort(),
      };
    })
    .sort((a, b) => (a.id < b.id ? -1 : 1)),
  states: [] as unknown[],
  elements: [] as unknown[],
};

const us = (await stateShapes('USA')).filter((s) => s.id !== 'DC');
const usNear = touching(us);
const usGet = await table(
  us.map((s) => s.props.wikidataid),
  {
    links,
    area,
    capital: '?c wdt:P36 ?v',
    population: '?c wdt:P1082 ?v',
    joined: '?c wdt:P571 ?v',
  },
);
facts.states = us
  .map(({ id, props: p }) => {
    const q = p.wikidataid;
    return {
      id,
      name: p.name as string,
      region: p.region as string,
      at: [Math.round(p.longitude * 10) / 10, Math.round(p.latitude * 10) / 10],
      links: Number(usGet(q, 'links')[0]),
      area: km2(usGet(q, 'area')),
      population: Math.max(...usGet(q, 'population').map(Number)),
      capital: usGet(q, 'capital'),
      joined: usGet(q, 'joined').map((d) => d.slice(0, 10)),
      near: [...usNear.get(id)!]
        .filter(([, n]) => n >= 2)
        .map(([o]) => o)
        .sort(),
    };
  })
  .sort((a, b) => (a.id < b.id ? -1 : 1));

const el = await sparql(
  `SELECT ?c ?cLabel ?n ?sym ?l WHERE { ?c wdt:P31 wd:Q11344; wdt:P1086 ?n; wdt:P246 ?sym; wikibase:sitelinks ?l. FILTER(?n <= 118) LABELS }`,
);
const seen = new Set<number>();
facts.elements = el
  .map((r) => ({ n: Number(r.n), name: r.cLabel, symbol: r.sym, links: Number(r.l) }))
  .sort((a, b) => a.n - b.n || b.links - a.links)
  .filter((e) => !seen.has(e.n) && seen.add(e.n));

const lines = (l: unknown[]) => `[\n${l.map((x) => JSON.stringify(x)).join(',\n')}\n]`;
const text = `{\n"countries": ${lines(facts.countries)},\n"states": ${lines(facts.states)},\n"elements": ${lines(facts.elements)}\n}\n`;
console.log(
  `${facts.countries.length} countries, ${facts.states.length} states, ${facts.elements.length} elements`,
);
const old = existsSync(FILE) ? new Set(readFileSync(FILE, 'utf8').split('\n')) : new Set();
const changed = text.split('\n').filter((l) => !old.has(l));
if (old.size) console.log(changed.join('\n') || 'No changes.');
if (process.argv.includes('--yes')) {
  writeFileSync(FILE, text);
  console.log(`Wrote ${FILE}`);
} else console.log(`Dry run. Add --yes to write ${FILE}`);
