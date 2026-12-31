// Single figures checked against the pages that publish them. The ledger in
// figures.txt names each figure and the evidence its source must show.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pool } from '../trivia/wiki';
import {
  creditOf,
  type Fact,
  fact,
  HERE,
  readCollection,
  SOURCES,
  type SourceId,
  wikidataUrl,
  wikipediaUrl,
} from './bank';
import { chunks } from './wikidata';

const AGENT = 'ZolveryContent/1.0 (https://github.com/AprovanLabs/zolvery)';
const USED = 'rough-guess';
/** How far a rounded figure may sit from its source. */
const NEAR = 0.02;

export interface Figure {
  fact: Fact;
  /** The address fetched to check it. */
  from: string;
  /** A regex the page must match, or a claim or series to read. */
  evidence: string;
}

const wbApi = (c: string, code: string, year: string | number) =>
  `https://api.worldbank.org/v2/country/${c}/indicator/${code}?date=${year}&format=json&per_page=500`;
const wbPage = (code: string, at: string) =>
  `https://data.worldbank.org/indicator/${code}?locations=${at}`;
const ISO2: Record<string, string> = { WLD: '1W', USA: 'US' };

/** Reads the ledger. See its opening lines for the format. */
export function readLedger(text = readFileSync(resolve(HERE, 'figures.txt'), 'utf8'), day = '') {
  const out: Figure[] = [];
  let set = '';
  let topic = '';
  let page = { source: 'published' as SourceId, by: '', url: '' };
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('@set ')) {
      [set, topic] = line.slice(5).split(' ');
      continue;
    }
    if (line.startsWith('@from ')) {
      const [source, by, url] = line.slice(6).split(' | ');
      page = { source: source as SourceId, by, url };
      continue;
    }
    const [id, amount, unit, subject, ...rest] = line.split(' | ');
    const evidence = rest.join(' | ');
    if (!evidence) throw new Error(`figures.txt: ${line}`);
    const place = unit === 'lat,lon';
    const value = place ? (amount.split(',').map(Number) as [number, number]) : Number(amount);
    let { source, by, url } = page;
    let from = url;
    let year: number | undefined;
    const [head] = evidence.split(' :: ');
    const kind = head.slice(0, head.indexOf(':'));
    const arg = head.slice(kind.length + 1);
    const parts = arg.split(' ');
    if (kind === 'wiki') {
      [source, by, url] = ['published', 'Wikipedia', wikipediaUrl(arg)];
      from = url;
    } else if (kind === 'wd') {
      [source, by, url] = ['wikidata', 'Wikidata', wikidataUrl(parts[0])];
      from = parts[0];
    } else if (kind === 'pm') {
      url = `https://europepmc.org/article/MED/${parts[0]}`;
      from = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=EXT_ID:${parts[0]}%20AND%20SRC:MED&resultType=core&format=json`;
      source = 'published';
      by = parts.slice(1).join(' ');
    } else if (kind === 'wb') {
      [source, by] = ['worldbank', `World Bank, World Development Indicators ${parts[2]}`];
      url = wbPage(parts[1], ISO2[parts[0]] ?? parts[0]);
      from = wbApi(parts[0], parts[1], parts[2]);
      year = Number(parts[2]);
    } else if (kind === 'owid') {
      source = 'published';
      by = parts
        .slice(3)
        .filter((p) => !p.startsWith('*'))
        .join(' ');
      url = `https://ourworldindata.org/grapher/${parts[0]}`;
      from = `${url}.csv?v=1&csvType=full&useColumnShortNames=false`;
      year = Number(parts[2]);
    } else if (kind === 'fdc') {
      [source, by] = ['published', 'USDA FoodData Central'];
      url = from = `https://fdc.nal.usda.gov/portal-data/external/${parts[0]}`;
    } else if (!url) throw new Error(`figures.txt: ${id} has no page`);
    out.push({
      from,
      evidence,
      fact: fact({
        id: `figure:${id}`,
        kind: place ? 'place' : 'measure',
        subject,
        set,
        topic,
        value,
        unit: place ? undefined : unit,
        year,
        source,
        by,
        url,
        license: SOURCES[source].license,
        checked: day,
        level: 2,
        review: 'checked',
        used: USED,
      }),
    });
  }
  return out;
}

async function fetchText(url: string): Promise<string> {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, {
        headers: { 'User-Agent': AGENT },
        signal: AbortSignal.timeout(60_000),
      });
      if (r.ok) return await r.text();
      if (r.status < 500 && r.status !== 429)
        throw Object.assign(new Error(`${r.status}`), { final: true });
      if (i >= 4) throw new Error(`${r.status}`);
    } catch (e: any) {
      if (e.final || i >= 4) throw new Error(`${url}: ${e.message}`);
    }
    await new Promise((r) => setTimeout(r, 3000 * (i + 1)));
  }
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  thinsp: ' ',
  ndash: '–',
  mdash: '—',
  minus: '−',
  times: '×',
  deg: '°',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  lsquo: '‘',
  sup2: '²',
  sup3: '³',
  frac12: '½',
};

/** The readable text of a page on one line. */
export function pageText(html: string): string {
  return html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<sup[^>]*reference[^>]*>[\s\S]*?<\/sup>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/?[a-z!](?:[^>"']|"[^"]*"|'[^']*')*>/gi, ' ')
    .replace(/&#(x?)([0-9a-f]+);/gi, (_, x, n) => String.fromCodePoint(parseInt(n, x ? 16 : 10)))
    .replace(/&([a-z0-9]+);/gi, (m, n) => ENTITIES[n] ?? m)
    .replace(/[\u200b\u2060\u00ad]/g, '')
    .replace(/\s+/g, ' ');
}

const kindOf = (e: string) => /^(wiki|wd|pm|wb|owid|fdc|sum):/.exec(e)?.[1] ?? 'page';

/** Claims of Wikidata items, fetched fresh. */
async function claims(ids: string[]) {
  const out = new Map<string, any>();
  await pool(chunks([...new Set(ids)], 40), 2, async (batch) => {
    const v = JSON.parse(
      await fetchText(
        `https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims&ids=${batch.join('|')}`,
      ),
    );
    for (const [id, e] of Object.entries<any>(v.entities)) out.set(id, e.claims ?? {});
  });
  return out;
}

/** Why a figure fails against what was fetched, or null. */
function mismatch(g: Figure, got: any): string | null {
  const kind = kindOf(g.evidence);
  const [head, pattern] = g.evidence.split(' :: ');
  const parts = head.slice(kind.length + 1).split(' ');
  const scale = Number(parts.find((p) => p.startsWith('*'))?.slice(1) ?? 1);
  const want = g.fact.value!;
  const near = (found: number[]) =>
    found.some((v) => Math.abs((v * scale) / (want as number) - 1) <= NEAR)
      ? null
      : `expected ${want}, found ${found.map((v) => v * scale).join(', ') || 'nothing'}`;
  if (kind === 'wd') {
    const all = (got[parts[1]] ?? []).filter((c: any) => c.rank !== 'deprecated');
    const best = all.filter((c: any) => c.rank === 'preferred');
    const list = best.length ? best : all;
    const vals = list.map((c: any) => c.mainsnak.datavalue?.value).filter(Boolean);
    if (Array.isArray(want))
      return vals.some(
        (v: any) => Math.abs(v.latitude - want[0]) < 0.15 && Math.abs(v.longitude - want[1]) < 0.15,
      )
        ? null
        : `expected ${want}, found ${vals.map((v: any) => `${v.latitude},${v.longitude}`).join(' ') || 'nothing'}`;
    return near(vals.map((v: any) => Number(v.amount)));
  }
  if (kind === 'wb')
    return near((got[1] ?? []).map((r: any) => r.value).filter((v: any) => v != null));
  if (kind === 'sum') {
    const hits = [...(got as string).matchAll(new RegExp(pattern, 'g'))];
    return near(hits.length ? [hits.reduce((t, m) => t + Number(m[1].replace(/,/g, '')), 0)] : []);
  }
  if (kind === 'owid') {
    const row = (got as string).split('\n').find((l) => {
      const c = l.split(',');
      return c[1] === parts[1] && c[2] === parts[2];
    });
    return near(row ? [Number(row.split(',')[3])] : []);
  }
  const re = new RegExp(kind === 'page' ? g.evidence : pattern, 'i');
  return re.test(got) ? null : `${g.fact.url} lacks /${re.source}/`;
}

/** Fetches every source in the ledger and returns the figures as facts. Throws listing any that fail. */
export async function checkFigures(
  day: string,
  ledger = readLedger(undefined, day),
): Promise<Fact[]> {
  const isClaim = (g: Figure) => kindOf(g.evidence) === 'wd';
  const got = await claims(ledger.filter(isClaim).map((g) => g.from));
  const pages = new Map<string, string>();
  for (const g of ledger) if (!isClaim(g)) pages.set(g.from, kindOf(g.evidence));
  await pool([...pages], 6, async ([url, kind]) => {
    try {
      const body = await fetchText(url);
      if (kind === 'wb') got.set(url, JSON.parse(body));
      else if (kind === 'owid') got.set(url, body);
      else if (kind === 'pm')
        got.set(url, pageText(JSON.parse(body).resultList.result[0]?.abstractText ?? ''));
      else got.set(url, pageText(body));
    } catch (e) {
      got.set(url, e);
    }
  });
  const bad: string[] = [];
  for (const g of ledger) {
    const v = got.get(g.from);
    const why = v instanceof Error ? v.message : v === undefined ? 'not found' : mismatch(g, v);
    if (why) bad.push(`${g.fact.id}: ${why}`);
  }
  if (bad.length) throw new Error(`${bad.length} figures failed:\n${bad.join('\n')}`);
  return ledger.map((g) => ({ ...g.fact, checked: day }));
}

/** The stored figures by their ledger id. */
export const storedFigures = () =>
  new Map(readCollection('figures').map((f) => [f.id.replace(/^figure:/, ''), f]));

/** Who published these figures, each named once. */
export function creditFor(facts: Fact[]): string {
  const names = [...new Set(facts.map(creditOf))];
  const all = names.join('; ');
  if (all.length > 140) throw new Error(`Credit too long: ${all}`);
  return all;
}

// ---------- Country figures for 2022 ----------

export const COUNTRY_YEAR = 2022;
const INDICATORS: Record<string, [string, string, string]> = {
  'SP.POP.TOTL': ['population', 'people', 'People'],
  'AG.LND.TOTL.K2': ['land area', 'km²', 'Earth'],
  'SP.DYN.CBRT.IN': ['birth rate', 'births per 1,000 people', 'People'],
  'AG.LND.FRST.K2': ['forest area', 'km²', 'Earth'],
  'EG.USE.ELEC.KH.PC': ['electricity use per person', 'kWh per year', 'Everyday'],
  'SP.DYN.LE00.IN': ['life expectancy', 'years', 'People'],
  'IS.AIR.PSGR': ['air passengers carried', 'passengers', 'Travel'],
  'AG.LND.ARBL.ZS': ['arable land', '% of land', 'Earth'],
};

/** One World Bank figure for a country in 2022. */
export function countryFact(
  iso3: string,
  at: string,
  name: string,
  code: string,
  value: number,
  day: string,
) {
  const [what, unit, topic] = INDICATORS[code];
  return fact({
    id: `wb${COUNTRY_YEAR}:${iso3}:${code}`,
    kind: 'measure',
    subject: `${name} ${what}`,
    set: code,
    topic,
    value,
    unit,
    year: COUNTRY_YEAR,
    more: { country: iso3 },
    source: 'worldbank',
    by: `World Bank, World Development Indicators ${COUNTRY_YEAR}`,
    url: wbPage(code, at),
    checked: day,
    level: 2,
    used: USED,
  });
}

/** Fetches the 2022 country figures again, by ISO code and name. */
export async function fetchCountries(names: Record<string, string>, day: string): Promise<Fact[]> {
  const out: Fact[] = [];
  for (const code of Object.keys(INDICATORS)) {
    const v = JSON.parse(await fetchText(wbApi(Object.keys(names).join(';'), code, COUNTRY_YEAR)));
    for (const r of v[1])
      if (r.value !== null)
        out.push(
          countryFact(
            r.countryiso3code,
            r.country.id,
            names[r.countryiso3code],
            code,
            r.value,
            day,
          ),
        );
  }
  return out;
}
