// Fetches open datasets for content generators and writes their data files.
// Downloads are kept in node_modules/.cache/zolvery/sources.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { checkData } from '../../packages/kit/src/compile/data';

export const CACHE = resolve('node_modules/.cache/zolvery/sources');
const AGENT = 'ZolveryContentBuilder/1.0 (https://github.com/AprovanLabs/zolvery)';

/** Downloads `url` once and returns the path of the copy. */
export async function download(url: string, name: string): Promise<string> {
  const file = resolve(CACHE, name);
  if (existsSync(file)) return file;
  mkdirSync(dirname(file), { recursive: true });
  console.log(`Downloading ${url}`);
  const res = await fetch(url, { headers: { 'user-agent': AGENT } });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  return file;
}

/** The first file of a zip archive. */
export function unzip(zip: Buffer): string {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error('Not a zip file');
  const dir = zip.readUInt32LE(end + 16);
  const method = zip.readUInt16LE(dir + 10);
  const size = zip.readUInt32LE(dir + 20);
  const head = zip.readUInt32LE(dir + 42);
  const start = head + 30 + zip.readUInt16LE(head + 26) + zip.readUInt16LE(head + 28);
  const body = zip.subarray(start, start + size);
  return (method === 8 ? inflateRawSync(body) : body).toString('utf8');
}

/** Asks a web API, politely and once. */
export async function api(url: string): Promise<any> {
  const file = resolve(CACHE, 'api', `${createHash('sha1').update(url).digest('hex')}.json`);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  mkdirSync(dirname(file), { recursive: true });
  for (let wait = 2000; ; wait *= 2) {
    const res = await fetch(url, { headers: { 'user-agent': AGENT } });
    if (res.ok) {
      const body = await res.text();
      writeFileSync(file, body);
      return JSON.parse(body);
    }
    if ((res.status !== 429 && res.status < 500) || wait > 120_000)
      throw new Error(`${url.slice(0, 120)}: ${res.status}`);
    await new Promise((r) => setTimeout(r, wait));
  }
}

const NATURAL_EARTH = 'ca96624a56bd078437bca8184e78163e5039ad19';

/** The features of a public-domain Natural Earth layer. */
export async function naturalEarth(layer: string): Promise<any[]> {
  const name = `ne_50m_${layer}.geojson`;
  const url = `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/${NATURAL_EARTH}/geojson/${name}`;
  return JSON.parse(readFileSync(await download(url, name), 'utf8')).features;
}

/** The lines of a source list, without comments or blanks. */
export const sourceLines = (slug: string) =>
  readFileSync(`scripts/puzzles/${slug}.txt`, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));

/** Writes `files`, by key, as the whole of a game's data when given `--yes`. */
export function emit(
  slug: string,
  files: Record<string, unknown>,
  extra: Record<string, string> = {},
) {
  const raw: Record<string, string> = {};
  for (const [k, v] of Object.entries(files)) raw[`${k}.json`] = JSON.stringify(v);
  const checked = checkData(raw);
  const sizes = Object.values(checked).map((t) => t.length);
  const total = sizes.reduce((a, b) => a + b, 0);
  console.log(
    `${sizes.length} files, ${Math.round(total / 1024)} KB, largest ${Math.round(Math.max(...sizes) / 1024)} KB`,
  );
  const dir = resolve('games', slug);
  if (!process.argv.includes('--yes')) {
    console.log(`Dry run. Add --yes to write ${dir}/data`);
    return;
  }
  rmSync(resolve(dir, 'data'), { recursive: true, force: true });
  const put = (path: string, body: string) => {
    const file = resolve(dir, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, body);
  };
  for (const [path, body] of Object.entries(raw)) put(`data/${path}`, `${body}\n`);
  for (const [path, body] of Object.entries(extra)) put(path, body);
  execFileSync('pnpm', ['exec', 'biome', 'format', '--write', resolve(dir, 'data')], {
    stdio: 'ignore',
  });
  console.log(`Wrote ${dir}/data`);
}
