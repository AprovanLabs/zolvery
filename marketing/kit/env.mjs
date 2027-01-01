// Where things live. Everything the toolkit writes goes under WORK, which git ignores.
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

// The bundler defines __KIT__ for capture code, which runs from a bundle in WORK.
export const KIT = typeof __KIT__ === 'string' ? __KIT__ : resolve(import.meta.dirname, '..');
export const REPO = resolve(KIT, '..');
export const WORK = resolve(process.env.MARKETING_WORK ?? `${REPO}/.data/marketing`);
export const OUT = resolve(process.env.MARKETING_OUT ?? `${WORK}/out`);
export const SAMPLES = resolve(process.env.MARKETING_SAMPLES ?? `${WORK}/samples`);
export const FPS = 30;
/** Length of the closing card every video ends on. */
export const END = 2.6;

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
export const dir = (d) => (mkdirSync(d, { recursive: true }), d);
export const ff = (...args) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...args.map(String)], { maxBuffer: 1 << 28 });
export const probe = (file, entry) => execFileSync('ffprobe', ['-v', 'error', '-show_entries', entry, '-of', 'csv=p=0', file], { encoding: 'utf8' }).trim();
export const frameFile = (take, f) => `takes/${take}/${String(f).padStart(5, '0')}.jpg`;

/** Built games: the catalog in dist/, then games compiled from recorded AI runs. */
export function catalog() {
  const main = `${REPO}/dist/games`, extra = `${WORK}/games`;
  if (!existsSync(`${main}/index.json`)) throw new Error('Build the checkout first: pnpm build --skip-checks');
  const read = (root) => (existsSync(`${root}/index.json`) ? json(`${root}/index.json`).map((g) => ({ ...g, root })) : []);
  return [...read(main), ...read(extra)];
}
