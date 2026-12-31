// Reads the data files a game keeps outside its bundle, in `data/`.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { DATA_LIMITS, dayOfKey, isDataKey } from '../runtime/data';
import type { DataFiles } from '../runtime/rules';

export const DATA_DIR = 'data';

const kb = (n: number) => `${Math.ceil(n / 1024)} KB`;

/** Checks data files given as JSON text by path under `data/`, and returns them compact. */
export function checkData(given: Record<string, string>): DataFiles {
  const out: DataFiles = {};
  let total = 0;
  const paths = Object.keys(given).sort();
  if (paths.length > DATA_LIMITS.files)
    throw new Error(`A game has at most ${DATA_LIMITS.files} data files`);
  for (const path of paths) {
    const at = `${DATA_DIR}/${path}`;
    const key = path.endsWith('.json') ? path.slice(0, -5) : '';
    if (!isDataKey(key))
      throw new Error(
        `${at}: name data files like europe.json, maps/europe.json, or daily/2027-01-31.json`,
      );
    let value: unknown;
    try {
      value = JSON.parse(given[path]);
    } catch (e) {
      throw new Error(`${at}: ${(e as Error).message}`);
    }
    if (value === null) throw new Error(`${at} holds null`);
    const text = JSON.stringify(value);
    if (text.length > DATA_LIMITS.chars)
      throw new Error(
        `${at} is ${kb(text.length)}. Split it into files of at most ${kb(DATA_LIMITS.chars)}.`,
      );
    total += text.length;
    out[key] = text;
  }
  if (total > DATA_LIMITS.totalChars)
    throw new Error(`The data is ${kb(total)}, over the limit of ${kb(DATA_LIMITS.totalChars)}`);
  if (paths.length && Object.keys(out).every((k) => dayOfKey(k) !== null))
    throw new Error('Add a data file outside data/daily for practice and for days without one');
  return out;
}

/** The data files of a game folder, or an empty object when it has none. */
export function readData(dir: string): DataFiles {
  const root = join(dir, DATA_DIR);
  if (!existsSync(root)) return {};
  const given: Record<string, string> = {};
  for (const e of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const file = join(e.parentPath, e.name);
    const path = relative(root, file).split(sep).join('/');
    if (path.split('/').some((p) => p.startsWith('.'))) continue;
    given[path] = readFileSync(file, 'utf8');
  }
  return checkData(given);
}

/** Every undated file in one object, which devices keep for offline play. */
export const packData = (files: DataFiles) =>
  `{${Object.keys(files)
    .filter((k) => dayOfKey(k) === null)
    .map((k) => `${JSON.stringify(k)}:${files[k]}`)
    .join(',')}}`;
