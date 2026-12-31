// Reads claims from Wikidata for the fact bank.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { CACHE } from '../sources';
import { get, pool, sparql } from '../trivia/wiki';

export const chunks = <T>(list: T[], n: number) =>
  Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, (i + 1) * n));

const EN = '?a schema:about ?x; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?t.';
const values = (ids: string[]) => `VALUES ?x { ${ids.map((i) => `wd:${i}`).join(' ')} }`;

/** Matches items of any of these classes. */
export const ofClass = (classes: string) =>
  `VALUES ?c { ${classes
    .split(' ')
    .map((c) => `wd:${c}`)
    .join(' ')} } ?x wdt:P31 ?c.`;

export interface Candidate {
  id: string;
  title: string;
  links: number;
}

/** The most widely covered items matching a pattern. */
export async function candidates(where: string, links: number, most: number): Promise<Candidate[]> {
  const rows = await sparql(
    `SELECT ?x ?l (SAMPLE(?t) AS ?n) WHERE { ${where} ?x wikibase:sitelinks ?l. FILTER(?l >= ${links}) ${EN} } GROUP BY ?x ?l ORDER BY DESC(?l) LIMIT ${most}`,
  );
  return rows.map((r) => ({ id: r.x, title: r.n, links: Number(r.l) }));
}

const PREFIXES = `PREFIX wd: <http://www.wikidata.org/entity/> PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX wikibase: <http://wikiba.se/ontology#> PREFIX schema: <http://schema.org/> `;

async function once(url: string, query: string, ms: number): Promise<Record<string, string>[]> {
  const r = await fetch(url, {
    method: 'POST',
    body: new URLSearchParams({ query, format: 'json' }),
    headers: {
      'User-Agent': 'ZolveryContent/1.0 (https://github.com/AprovanLabs/zolvery)',
      Accept: 'application/sparql-results+json',
    },
    signal: AbortSignal.timeout(ms),
  });
  if (!r.ok) throw new Error(`${r.status} from ${url}`);
  const v = await r.json();
  return v.results.bindings.map((b: any) =>
    Object.fromEntries(
      Object.entries<any>(b).map(([k, x]) => [
        k,
        String(x.value).replace('http://www.wikidata.org/entity/', ''),
      ]),
    ),
  );
}

/**
 * Like `candidates`, for broad classes. Asks the faster QLever copy of Wikidata
 * first and falls back to Wikidata's own service. Only discovery relies on it.
 */
export async function broad(where: string, links: number, most: number): Promise<Candidate[]> {
  const match = `?x wikibase:sitelinks ?l. FILTER(?l >= ${links})`;
  const query = `SELECT DISTINCT ?x ?l ?t WHERE { ${where} ${match} ${EN} } ORDER BY DESC(?l) ?x LIMIT ${most}`;
  const file = resolve(CACHE, 'broad', `${createHash('sha1').update(query).digest('hex')}.json`);
  let rows: Record<string, string>[] | undefined = existsSync(file)
    ? JSON.parse(readFileSync(file, 'utf8'))
    : undefined;
  for (let i = 0; !rows && i < 3; i++) {
    try {
      rows = await once('https://qlever.dev/api/wikidata', PREFIXES + query, 40_000);
    } catch {
      await new Promise((ok) => setTimeout(ok, 3000 * (i + 1)));
    }
  }
  if (!rows) {
    const m = /^VALUES (\?\w) \{ ([^}]*) \} (\?x wdt:P\d+) \1\.(.*)$/.exec(where);
    const parts = m ? m[2].split(' ').map((c) => `${m[3]} ${c}.${m[4]}`) : [where];
    const ids: Record<string, string>[] = [];
    for (const p of parts)
      ids.push(
        ...(await once(
          'https://query.wikidata.org/sparql',
          `SELECT DISTINCT ?x ?l WHERE { ${p} ${match} }`,
          70_000,
        )),
      );
    const top = [...new Map(ids.map((r) => [r.x, r])).values()]
      .sort((x, y) => Number(y.l) - Number(x.l))
      .slice(0, most);
    const l = new Map(top.map((r) => [r.x, r.l]));
    rows = (await batched([...l.keys()], (v) => `SELECT ?x ?t WHERE { ${v} ${EN} }`, 300)).map(
      (r) => ({ ...r, l: l.get(r.x)! }),
    );
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(rows));
  return rows.map((r) => ({ id: r.x, title: r.t, links: Number(r.l) }));
}

async function batched(ids: string[], query: (v: string) => string, n = 150) {
  return (await pool(chunks([...new Set(ids)], n), 2, (c) => sparql(query(values(c))))).flat();
}

function group<T>(rows: Record<string, string>[], f: (r: Record<string, string>) => T) {
  const out = new Map<string, T[]>();
  for (const r of rows) {
    const list = out.get(r.x) ?? [];
    list.push(f(r));
    out.set(r.x, list);
  }
  return out;
}

export interface Dated {
  year: number;
  /** 9 is a year, 10 a month, 11 a day. */
  precision: number;
  /** Marked as approximate or disputed. */
  vague: boolean;
}

/** Every date, other than deprecated ones, that items give for a property. */
export async function dates(ids: string[], p: string): Promise<Map<string, Dated[]>> {
  const rows = await batched(
    ids,
    (
      v,
    ) => `SELECT ?x ?y ?pr (COUNT(?q) AS ?v) WHERE { ${v} ?x p:${p} ?s. ?s wikibase:rank ?r. FILTER(?r != wikibase:DeprecatedRank)
    ?s psv:${p} ?n. ?n wikibase:timeValue ?d; wikibase:timePrecision ?pr. BIND(YEAR(?d) AS ?y)
    OPTIONAL { VALUES ?k { pq:P1480 pq:P1319 pq:P1326 } ?s ?k ?q } } GROUP BY ?x ?s ?y ?pr`,
  );
  return group(rows, (r) => ({
    year: Number(r.y),
    precision: Number(r.pr),
    vague: Number(r.v) > 0,
  }));
}

/** Years attached to a claim, such as when an office began or an award was won. */
export async function when(ids: string[], p: string, of: string[], q: string) {
  const rows = await batched(
    ids,
    (v) => `SELECT DISTINCT ?x ?y WHERE { ${v} VALUES ?o { ${of.map((i) => `wd:${i}`).join(' ')} }
    ?x p:${p} ?s. ?s ps:${p} ?o; pq:${q} ?d; wikibase:rank ?r. FILTER(?r != wikibase:DeprecatedRank) BIND(YEAR(?d) AS ?y) }`,
  );
  return group(rows, (r): Dated => ({ year: Number(r.y), precision: 9, vague: false }));
}

export interface Amount {
  /** In the unit Wikidata normalizes to, or the stated unit. */
  value: number;
  unit: string;
  year?: number;
  /** True when a qualifier narrows what was measured. */
  part: boolean;
}

/** Best-ranked amounts for a property. */
export async function amounts(ids: string[], p: string): Promise<Map<string, Amount[]>> {
  const rows = await batched(
    ids,
    (
      v,
    ) => `SELECT ?x ?v ?u (MAX(?yr) AS ?y) (COUNT(?q) AS ?n) WHERE { ${v} ?x p:${p} ?s. ?s a wikibase:BestRank.
    { ?s psn:${p} ?m } UNION { FILTER NOT EXISTS { ?s psn:${p} [] } ?s psv:${p} ?m }
    ?m wikibase:quantityAmount ?v; wikibase:quantityUnit ?u.
    OPTIONAL { ?s pq:P585 ?d. BIND(YEAR(?d) AS ?yr) }
    OPTIONAL { VALUES ?k { pq:P518 pq:P1011 pq:P642 pq:P1013 } ?s ?k ?q } } GROUP BY ?x ?s ?v ?u`,
  );
  return group(rows, (r) => ({
    value: Number(r.v),
    unit: r.u,
    year: r.y ? Number(r.y) : undefined,
    part: Number(r.n) > 0,
  }));
}

/** The English names of what items link to through a property. */
export async function linked(ids: string[], p: string): Promise<Map<string, string[]>> {
  const rows = await batched(
    ids,
    (v) => `SELECT DISTINCT ?x ?n WHERE { ${v} ?x wdt:${p} ?o.
    OPTIONAL { ?o rdfs:label ?e FILTER(lang(?e) = 'en') } OPTIONAL { ?o rdfs:label ?m FILTER(lang(?m) = 'mul') }
    BIND(COALESCE(?e, ?m) AS ?n) FILTER(BOUND(?n)) }`,
  );
  const out = group(rows, (r) => r.n);
  for (const l of out.values()) l.sort();
  return out;
}

export async function located(ids: string[]): Promise<Map<string, [number, number]>> {
  const rows = await batched(ids, (v) => `SELECT ?x ?c WHERE { ${v} ?x wdt:P625 ?c }`);
  const out = new Map<string, [number, number]>();
  for (const r of rows) {
    const m = /^Point\(([-\d.eE]+) ([-\d.eE]+)\)$/.exec(r.c);
    if (m && !out.has(r.x)) out.set(r.x, [Number(m[2]), Number(m[1])]);
  }
  return out;
}

/** English descriptions, which are CC0 like the rest of Wikidata. */
export async function described(ids: string[]): Promise<Map<string, string>> {
  const rows = await batched(
    ids,
    (v) => `SELECT ?x ?d WHERE { ${v} ?x schema:description ?d FILTER(lang(?d) = 'en') }`,
    300,
  );
  return new Map(rows.map((r) => [r.x, r.d]));
}

/** Coordinates and Wikidata ids of English Wikipedia articles, following redirects. */
export async function articles(titles: string[]) {
  const out = new Map<string, { title: string; id: string; at?: [number, number] }>();
  await pool(chunks([...new Set(titles)], 50), 3, async (batch) => {
    const q = new URLSearchParams({
      action: 'query',
      format: 'json',
      formatversion: '2',
      redirects: '1',
      prop: 'pageprops|coordinates',
      ppprop: 'wikibase_item|disambiguation',
      colimit: 'max',
      titles: batch.join('|'),
    });
    const { query } = await get(`https://en.wikipedia.org/w/api.php?${q}`);
    const hop = new Map<string, string>();
    for (const m of [...(query.normalized ?? []), ...(query.redirects ?? [])])
      hop.set(m.from, m.to);
    const pages = new Map<string, any>(query.pages.map((p: any) => [p.title, p]));
    for (const t of batch) {
      let at = t;
      for (let k = 0; k < 3 && hop.has(at); k++) at = hop.get(at)!;
      const p = pages.get(at);
      const props = p?.pageprops ?? {};
      if (!props.wikibase_item || 'disambiguation' in props) continue;
      const c = p.coordinates?.[0];
      out.set(t, { title: at, id: props.wikibase_item, at: c ? [c.lat, c.lon] : undefined });
    }
  });
  return out;
}

/** A title without its disambiguation. */
export const bare = (t: string) => t.replace(/ \([^)]*\)$/, '');
