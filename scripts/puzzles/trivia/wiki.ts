// Shared by the generators of trivia games. Facts come from Wikidata (CC0) and
// familiarity from English Wikipedia pageviews. Each generator keeps what it
// fetched in a snapshot beside it, so `pnpm puzzles <slug>` runs offline and
// writes the same files. `--refresh` fetches again; `--yes` writes.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { chance, deriveSeed } from 'zolvery/runtime';
import type { Random } from '../../../packages/kit/src/api';

const AGENT = 'ZolveryContent/1.0 (https://github.com/AprovanLabs/zolvery)';
const CACHE = resolve('node_modules/.cache/zolvery/wiki');
const HERE = resolve('scripts/puzzles/trivia');
export const WRITE = process.argv.includes('--yes');
const REFRESH = process.argv.includes('--refresh');

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function get(url: string, init: RequestInit = {}): Promise<any> {
  const file = resolve(
    CACHE,
    `${createHash('sha1')
      .update(url + (init.body ?? ''))
      .digest('hex')}`,
  );
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  for (let i = 0; ; i++) {
    let wait = Math.min(30000, 2000 * 2 ** i);
    try {
      const r = await fetch(url, {
        ...init,
        headers: { 'User-Agent': AGENT, Accept: 'application/json', ...init.headers },
        signal: AbortSignal.timeout(90_000),
      });
      if (r.status === 404) return null;
      if (r.ok) {
        const v = await r.json();
        mkdirSync(CACHE, { recursive: true });
        writeFileSync(file, JSON.stringify(v));
        return v;
      }
      if (i >= 8) throw new Error(`${r.status} from ${url.slice(0, 120)}`);
      wait = Math.max(wait, Number(r.headers.get('retry-after') ?? 0) * 1000);
    } catch (e) {
      if (i >= 8) throw e;
    }
    await sleep(wait);
  }
}

export async function pool<T, R>(items: T[], n: number, f: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await f(items[i]);
      }
    }),
  );
  return out;
}

const chunks = <T>(list: T[], n: number) =>
  Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, (i + 1) * n));

/** Rows of a Wikidata query, with items shortened to their ids. */
export async function sparql(query: string): Promise<Record<string, string>[]> {
  const v = await get('https://query.wikidata.org/sparql', {
    method: 'POST',
    body: new URLSearchParams({ query, format: 'json' }).toString(),
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/sparql-results+json',
    },
  });
  return v.results.bindings.map((b: any) =>
    Object.fromEntries(
      Object.entries<any>(b).map(([k, x]) => [
        k,
        String(x.value).replace('http://www.wikidata.org/entity/', ''),
      ]),
    ),
  );
}

export interface Item {
  id: string;
  /** English Wikipedia title. */
  title: string;
  label: string;
  aliases: string[];
  about: string;
  /** Number of Wikimedia sites with a page. */
  links: number;
}

const api = (host: string, params: Record<string, string>) =>
  get(`https://${host}/w/api.php?${new URLSearchParams({ format: 'json', ...params })}`);

/** Wikidata items by id or by English Wikipedia title. Keys are what was asked for. */
export async function items(keys: string[]): Promise<Map<string, Item>> {
  const out = new Map<string, Item>();
  const unique = [...new Set(keys)];
  const isId = (k: string) => /^Q\d+$/.test(k);
  const batches = [
    ...chunks(unique.filter(isId), 50),
    ...chunks(
      unique.filter((k) => !isId(k)),
      50,
    ),
  ];
  await pool(batches, 3, async (batch) => {
    const byId = isId(batch[0]);
    const v = await api('www.wikidata.org', {
      action: 'wbgetentities',
      props: 'labels|aliases|descriptions|sitelinks',
      languages: 'en|mul',
      ...(byId ? { ids: batch.join('|') } : { sites: 'enwiki', titles: batch.join('|') }),
    });
    for (const e of Object.values<any>(v.entities ?? {})) {
      if (!e.id || e.missing !== undefined) continue;
      const title: string = e.sitelinks?.enwiki?.title ?? '';
      const item: Item = {
        id: e.id,
        title,
        label: e.labels?.en?.value ?? e.labels?.mul?.value ?? title,
        aliases: [...(e.aliases?.en ?? []), ...(e.aliases?.mul ?? [])].map((a: any) => a.value),
        about: e.descriptions?.en?.value ?? '',
        links: Object.keys(e.sitelinks ?? {}).filter((s) => s.endsWith('wiki')).length,
      };
      if (byId) out.set(e.id, item);
      else out.set(title, item);
    }
  });
  return out;
}

/** Follows redirects, so a title names the article itself. */
export async function resolveTitles(titles: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  await pool(chunks([...new Set(titles)], 50), 3, async (batch) => {
    const v = await api('en.wikipedia.org', {
      action: 'query',
      redirects: '1',
      titles: batch.join('|'),
    });
    const hop = new Map<string, string>();
    for (const r of [...(v.query.normalized ?? []), ...(v.query.redirects ?? [])])
      hop.set(r.from, r.to);
    for (const t of batch) {
      let at = t;
      while (hop.has(at)) at = hop.get(at)!;
      out.set(t, at);
    }
  });
  return out;
}

/** English Wikipedia views of each article over the last 60 days, in thousands. */
export async function views(titles: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const batch of chunks([...new Set(titles.filter(Boolean))], 50)) {
    let more: Record<string, string> = {};
    do {
      const v = await api('en.wikipedia.org', {
        action: 'query',
        prop: 'pageviews',
        pvipdays: '60',
        titles: batch.join('|'),
        ...more,
      });
      for (const p of Object.values<any>(v.query?.pages ?? {})) {
        if (!p.pageviews) continue;
        const days = Object.values<number | null>(p.pageviews).filter((n) => n !== null);
        // The median day ignores one-off spikes.
        days.sort((a, b) => a - b);
        out.set(p.title, ((days[days.length >> 1] ?? 0) * 60) / 1000);
      }
      more = v.continue ?? {};
    } while (Object.keys(more).length);
  }
  return out;
}

/** What was fetched before, or a fresh fetch with `--refresh`. */
export async function snapshot<T>(name: string, fetchAll: () => Promise<T>): Promise<T> {
  const file = resolve(HERE, `${name}.snapshot.json`);
  if (!REFRESH && existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  const v = await fetchAll();
  writeJson(file, v);
  return v;
}

function writeJson(file: string, v: unknown) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(v)}\n`);
}

export const format = (path: string) =>
  execFileSync(resolve('node_modules/.bin/biome'), ['format', '--write', path], {
    stdio: 'ignore',
  });

export const source = (name: string) => readFileSync(resolve(HERE, name), 'utf8');

export const seeded = async (...parts: string[]): Promise<Random> =>
  chance(await deriveSeed('zolvery-trivia', ...parts));

export const dayKey = (i: number) => `days/${String(i).padStart(3, '0')}`;

/** Replaces a game's data files. */
export function writeData(slug: string, files: Record<string, unknown>) {
  const dir = resolve('games', slug, 'data');
  const sizes = Object.values(files).map((v) => JSON.stringify(v).length);
  const total = sizes.reduce((a, b) => a + b, 0);
  console.log(
    `${sizes.length} files, ${Math.round(total / 1024)} KB, largest ${Math.round(Math.max(...sizes) / 1024)} KB`,
  );
  if (Math.max(...sizes) > 60 * 1024) throw new Error('A file is too large for one match');
  if (!WRITE) {
    console.log(`Dry run. Add --yes to write ${dir}`);
    return;
  }
  rmSync(dir, { recursive: true, force: true });
  for (const [k, v] of Object.entries(files)) writeJson(resolve(dir, `${k}.json`), v);
  format(dir);
  console.log(`Wrote ${dir}`);
}

/** The opening text of each article, used only to check facts. */
export async function intros(titles: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  await pool(chunks([...new Set(titles)], 20), 3, async (batch) => {
    const v = await api('en.wikipedia.org', {
      action: 'query',
      prop: 'extracts',
      exintro: '1',
      explaintext: '1',
      exlimit: '20',
      titles: batch.join('|'),
    });
    for (const p of Object.values<any>(v.query.pages)) out.set(p.title, p.extract ?? '');
  });
  return out;
}
