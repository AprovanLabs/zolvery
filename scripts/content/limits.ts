// How much puzzle content this repository keeps. See docs/decisions/0088-capped-public-content.md.
import { readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { LISTING_FILE } from '../../packages/kit/src/platform/discovery';

const KB = 1024;

/** Bytes of built-in content one game may hold. */
export const DATASET_BYTES = 512 * KB;

/** Games allowed more: those already larger are frozen at their size, and one in review has room. */
export const ALLOWED: Record<string, number> = {
  'close-in-meaning': 2_998_158,
  'name-the-flag': 694_010,
  'past-the-obvious': 639_019,
  'mark-the-map': 582_827,
  'fits-both': 768 * KB,
};

/** The public sample of past days in `datasets/`. */
export const SAMPLE = {
  /** Days that must pass after a day ends. */
  wait: 7,
  days: 90,
  bytes: 256 * KB,
  totalBytes: 10 * 1024 * KB,
} as const;

const counts = (path: string) =>
  path.startsWith('data/') || (/\.(txt|json|jsonl|csv|tsv)$/.test(path) && path !== LISTING_FILE);

/** Bytes of a game folder's data files and inline content. */
export function datasetBytes(dir: string): number {
  let n = 0;
  for (const e of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const file = join(e.parentPath, e.name);
    const path = relative(dir, file).split(sep).join('/');
    if (counts(path) && !path.split('/').some((p) => p.startsWith('.'))) n += statSync(file).size;
  }
  return n;
}

export function datasetProblem(slug: string, bytes: number): string | null {
  const most = ALLOWED[slug] ?? DATASET_BYTES;
  return bytes > most
    ? `games/${slug} holds ${bytes} bytes of content, over its limit of ${most}. See docs/game-data.md.`
    : null;
}
