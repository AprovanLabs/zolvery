// The private folder for puzzle content kept out of this repository. See docs/content-export.md.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import type { SupplyBatch } from '../../packages/kit/src/platform/supply';
import { newSeed } from '../../packages/kit/src/runtime/seed';

/** Batches shipped with the server. */
export const SHIPPED = resolve('apps/server/src/supply/batches');

export interface ContentFolder {
  root: string;
  /** Drafted batches, ready to upload. */
  batches: string;
  /** The latest full export. */
  exported: string;
  exportedBatches: string;
  games: string;
  seed: string;
}

/** The real path of `path`, following links in the part that exists. */
function real(path: string): string {
  if (existsSync(path)) return realpathSync(path);
  const up = dirname(path);
  return up === path ? path : join(real(up), basename(path));
}

/** Resolves the private folder and refuses one inside the repository. */
export function contentFolder(given?: string, repo = resolve('.')): ContentFolder {
  const root = resolve(given || process.env.ZOLVERY_CONTENT || join(homedir(), 'zolvery-content'));
  const rel = relative(real(resolve(repo)), real(root));
  if (!rel || (!rel.startsWith('..') && !isAbsolute(rel)))
    throw new Error(`${root} is inside the repository. Choose a private folder outside it.`);
  const exported = join(root, 'export');
  return {
    root,
    batches: join(root, 'batches'),
    exported,
    exportedBatches: join(exported, 'batches'),
    games: join(root, 'games'),
    seed: join(root, 'seed'),
  };
}

export const readSeed = (f: ContentFolder) =>
  existsSync(f.seed) ? readFileSync(f.seed, 'utf8').trim() || null : null;

/** The secret that seeds drafts, made on first use. */
export function keepSeed(f: ContentFolder, fresh: string = newSeed()): string {
  const had = readSeed(f);
  if (had) return had;
  mkdirSync(f.root, { recursive: true, mode: 0o700 });
  writeFileSync(f.seed, `${fresh}\n`, { mode: 0o600 });
  return fresh;
}

export function readBatches(dir: string): SupplyBatch[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((n) => n.endsWith('.json'))
    .sort()
    .map((n) => JSON.parse(readFileSync(join(dir, n), 'utf8')));
}

/** Ids of facts earlier batches took for `game`. Only a local draft named `except` is left out. */
export function takenIds(f: ContentFolder, game: string, except = '', shipped = SHIPPED) {
  const ids = new Set<string>();
  const all = [
    ...readBatches(shipped),
    ...readBatches(f.exportedBatches),
    ...readBatches(f.batches).filter((b) => b.id !== except),
  ];
  for (const b of all) if (b.game === game) for (const d of b.items) ids.add(d.id);
  return ids;
}

/** Whether a batch with this id has already gone out. */
export const delivered = (f: ContentFolder, id: string, shipped = SHIPPED) =>
  [...readBatches(shipped), ...readBatches(f.exportedBatches)].some((b) => b.id === id);

/** One item per line keeps diffs readable. */
export function batchText(b: SupplyBatch): string {
  const head = JSON.stringify({ ...b, items: [] }).slice(0, -2);
  return `${head}\n${b.items.map((d) => JSON.stringify(d)).join(',\n')}\n]}\n`;
}
