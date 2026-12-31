// Builds Name the Flag's flags from flag-icons (MIT) and their regions from
// Natural Earth. Detailed flags are redrawn as small palette PNGs.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import { chance, deriveSeed } from 'zolvery/runtime';
import { CACHE, download, emit, naturalEarth, sourceLines } from './sources';

const COMMIT = '0b7f5e045459dcbe10dcfa81cd8d4a03d47f3499'; // v7.9.0
const ROUNDS = 5;
const PER_FILE = 10;
const DAYS = 44;
/** Larger drawings become pictures. */
const SVG_MOST = 12_000;

const REGIONS: Record<string, [string, string]> = {
  'Northern Europe': ['Northern Europe', 'europe'],
  'Western Europe': ['Western Europe', 'europe'],
  'Southern Europe': ['Southern Europe', 'europe'],
  'Eastern Europe': ['Eastern Europe', 'europe'],
  'Western Asia': ['Western Asia', 'asia'],
  'Central Asia': ['Central Asia', 'asia'],
  'Southern Asia': ['South Asia', 'asia'],
  'Eastern Asia': ['East Asia', 'asia'],
  'South-Eastern Asia': ['Southeast Asia', 'asia'],
  'Northern Africa': ['North Africa', 'africa'],
  'Western Africa': ['West Africa', 'africa'],
  'Middle Africa': ['Central Africa', 'africa'],
  'Eastern Africa': ['East Africa', 'africa'],
  'Southern Africa': ['Southern Africa', 'africa'],
  'Northern America': ['North America', 'americas'],
  'Central America': ['Central America', 'americas'],
  Caribbean: ['Caribbean', 'americas'],
  'South America': ['South America', 'americas'],
  'Australia and New Zealand': ['Australia and New Zealand', 'oceania'],
  Melanesia: ['Pacific Islands', 'oceania'],
  Micronesia: ['Pacific Islands', 'oceania'],
  Polynesia: ['Pacific Islands', 'oceania'],
};
const MOVED: Record<string, string> = { mx: 'Northern America', cy: 'Southern Europe' };

const tgz = await download(
  `https://codeload.github.com/lipis/flag-icons/tar.gz/${COMMIT}`,
  'flag-icons.tgz',
);
const src = resolve(CACHE, 'flag-icons');
mkdirSync(src, { recursive: true });
execFileSync('tar', ['xzf', tgz, '-C', src, '--strip-components=1']);
const all: { code: string; name: string; iso: boolean }[] = JSON.parse(
  readFileSync(resolve(src, 'country.json'), 'utf8'),
);

const level = new Map<string, number>();
const names = new Map<string, string[]>();
const extra = new Map<string, string>();
const skip = new Set<string>();
let at = 3;
for (const line of sourceLines('name-the-flag')) {
  if (line.startsWith('[')) at = Number(line[1]);
  else if (line.startsWith('-')) skip.add(line.slice(1));
  else if (line.startsWith('+')) {
    const [code, region] = line.slice(1).split('|');
    extra.set(code, region);
  } else if (line.includes('=')) {
    const [code, rest] = line.split('=');
    names.set(code, rest.split('|'));
  } else for (const code of line.split(/\s+/)) if (!level.has(code)) level.set(code, at);
}

const sub = new Map<string, string>();
for (const { properties: p } of await naturalEarth('admin_0_countries')) {
  const code = String(p.ISO_A2_EH).toLowerCase();
  if (
    p.TYPE === 'Sovereign country' ||
    p.TYPE === 'Sovereignty' ||
    (p.TYPE === 'Country' && p.SOVEREIGNT === p.ADMIN) ||
    ['il', 'tw'].includes(code)
  )
    if (!sub.has(code) || p.ISO_A2 === p.ISO_A2_EH) sub.set(code, p.SUBREGION);
}
// Too small for the map, or filed oddly.
sub.set('tv', 'Polynesia');
sub.set('au', 'Australia and New Zealand');

await initWasm(
  readFileSync(createRequire(import.meta.url).resolve('@resvg/resvg-wasm/index_bg.wasm')),
);

function chunk(type: string, body: Buffer) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])));
  return Buffer.concat([head, body, crc]);
}

/** An indexed PNG of at most 64 colors. */
function picture(svg: string, width: number): Buffer {
  const r = new Resvg(svg, { fitTo: { mode: 'width', value: width }, background: 'white' });
  const img = r.render();
  const { width: w, height: h, pixels } = img;
  const key = (i: number) =>
    ((pixels[i] >> 3) << 10) | ((pixels[i + 1] >> 3) << 5) | (pixels[i + 2] >> 3);
  const count = new Map<number, number[]>();
  for (let i = 0; i < pixels.length; i += 4) {
    const k = key(i);
    const c = count.get(k) ?? [0, 0, 0, 0];
    c[0] += pixels[i];
    c[1] += pixels[i + 1];
    c[2] += pixels[i + 2];
    c[3]++;
    count.set(k, c);
  }
  const colors = [...count.entries()]
    .map(([k, c]) => ({ k, n: c[3], rgb: [c[0] / c[3], c[1] / c[3], c[2] / c[3]] }))
    .sort((a, b) => b.n - a.n || a.k - b.k);
  const gap = (a: number[], b: number[]) =>
    (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const palette: number[][] = [];
  for (const c of colors) {
    if (palette.length === 64) break;
    if (palette.every((p) => gap(p, c.rgb) > 500)) palette.push(c.rgb.map(Math.round));
  }
  const index = new Map<number, number>();
  for (const c of colors) {
    let best = 0;
    palette.forEach((p, i) => {
      if (gap(p, c.rgb) < gap(palette[best], c.rgb)) best = i;
    });
    index.set(c.k, best);
  }
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) raw[y * (w + 1) + 1 + x] = index.get(key((y * w + x) * 4))!;
  img.free();
  r.free();
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 3;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('PLTE', Buffer.from(palette.flat())),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function drawing(code: string): string {
  const svg = readFileSync(resolve(src, 'flags/4x3', `${code}.svg`), 'utf8')
    .replace(/\s*id="flag-icons-[^"]*"/, '')
    .replace(/\s*\n\s*/g, '')
    .replace('<svg ', '<svg width="640" height="480" ');
  if (svg.length <= SVG_MOST)
    return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  return `data:image/png;base64,${picture(svg, 360).toString('base64')}`;
}

interface Flag {
  code: string;
  name: string;
  region: string;
  continent: string;
  level: number;
  art: string;
}
const files: Record<string, unknown> = {};
const flags: Flag[] = [];
const lines: string[] = [];
const continentOf = (region: string) => Object.values(REGIONS).find(([r]) => r === region)![1];
for (const c of all) {
  if (skip.has(c.code)) continue;
  const where = MOVED[c.code] ?? sub.get(c.code);
  const added = extra.get(c.code);
  if (!added && !where) continue;
  const [region, continent] = added ? [added, continentOf(added)] : REGIONS[where!];
  const [name, ...aliases] = names.get(c.code) ?? [c.name];
  const art = createHash('sha256').update(`flag:${c.code}`).digest('hex').slice(0, 10);
  files[`art/${art}`] = drawing(c.code);
  flags.push({ code: c.code, name, region, continent, level: level.get(c.code) ?? 3, art });
  lines.push([c.code, name, ...aliases].join('|'));
}
for (const code of [...level.keys(), ...extra.keys(), ...names.keys()])
  if (!flags.some((f) => f.code === code)) throw new Error(`No flag for ${code}`);

const byLevel = [1, 2, 3].map((l) => flags.filter((f) => f.level === l));
console.log(
  flags.length,
  'flags',
  byLevel.map((l) => l.length),
);
if (flags.length < DAYS * ROUNDS) throw new Error('Too few flags');
for (const k of new Set(flags.map((f) => f.continent)))
  files[`continents/${k}`] = flags.filter((f) => f.continent === k);

// Every flag comes up once before any repeats, easiest first each day.
const random = chance(await deriveSeed('zolvery-puzzles', 'name-the-flag'));
const pool = random
  .shuffle(flags)
  .sort((a, b) => a.level - b.level)
  .slice(0, DAYS * ROUNDS);
const days: Flag[][] = Array.from({ length: DAYS }, () => []);
for (let k = 0; k < ROUNDS; k++) {
  const band = random.shuffle(pool.slice(k * DAYS, (k + 1) * DAYS));
  for (const d of random.shuffle(days)) {
    let i = band.findIndex((f) => d.every((o) => o.continent !== f.continent));
    if (i < 0) i = band.findIndex((f) => d.every((o) => o.region !== f.region));
    d.push(band.splice(Math.max(0, i), 1)[0]);
  }
}
for (let i = 0; i < DAYS; i += PER_FILE)
  files[`days/${i / PER_FILE}`] = days.slice(i, i + PER_FILE);
if (process.argv.includes('--list'))
  for (const f of flags) console.log(f.level, f.code, f.name, f.region);
emit('name-the-flag', files, { 'countries.txt': `${lines.join('\n')}\n` });
