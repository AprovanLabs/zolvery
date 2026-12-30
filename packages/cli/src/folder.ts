// A game folder on disk. The CLI keeps its own state in `.zolvery/`.
import { lstat, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { decodeSource, encodeSource } from 'zolvery/maker';
import {
  entryOf,
  pathProblem,
  SOURCE_LIMITS,
  type SourceFiles,
  sourceProblem,
} from 'zolvery/platform';

export class CliError extends Error {}

/** Files that belong to a project around the game. */
const PROJECT = new Set([
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'jsconfig.json',
  'README.md',
  'AGENTS.md',
  'CLAUDE.md',
]);

export interface Folder {
  files: SourceFiles;
  /** Files left out because games can't hold them. */
  skipped: string[];
}

export async function readFolder(dir: string): Promise<Folder> {
  const raw: Record<string, string | Uint8Array> = {};
  const skipped: string[] = [];
  let bytes = 0;
  const walk = async (prefix: string) => {
    for (const e of await readdir(join(dir, prefix), { withFileTypes: true })) {
      const path = prefix + e.name;
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      if (e.isDirectory()) {
        if (path.split('/').length < 4) await walk(`${path}/`);
        else skipped.push(`${path}/`);
      } else if (e.isFile()) {
        if (PROJECT.has(path) || pathProblem(path)) {
          skipped.push(path);
          continue;
        }
        bytes += (await lstat(join(dir, path))).size;
        if (bytes > SOURCE_LIMITS.totalBytes)
          throw new CliError(`This game is larger than ${SOURCE_LIMITS.totalBytes / 1024} KB`);
        raw[path] = await readFile(join(dir, path));
      }
    }
  };
  await walk('').catch((e) => {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') throw new CliError(`No folder at ${dir}`);
    throw e;
  });
  return { files: encodeSource(raw), skipped };
}

/** Reads a folder that must hold a valid game. */
export async function readSource(dir: string): Promise<Folder> {
  const folder = await readFolder(dir);
  if (!entryOf(folder.files))
    throw new CliError(`No game.tsx in ${dir}. Start one with \`zolvery new <folder>\`.`);
  const bad = sourceProblem(folder.files);
  if (bad) throw new CliError(bad);
  return folder;
}

export const sameFiles = (a: SourceFiles, b: SourceFiles) => {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && JSON.stringify(a[k]) === JSON.stringify(b[k]))
  );
};

/** Refuses to write through a link that leads out of the folder. */
async function safe(dir: string, path: string) {
  let at = dir;
  for (const part of path.split('/')) {
    at = join(at, part);
    const s = await lstat(at).catch(() => null);
    if (!s) return;
    if (s.isSymbolicLink()) throw new CliError(`${path} goes through a link`);
  }
}

/** Makes the game files in `dir` match `next`. Files games can't hold are left alone. */
export async function writeFolder(dir: string, before: SourceFiles, next: SourceFiles) {
  const decoded = decodeSource(next);
  for (const path of [...Object.keys(before), ...Object.keys(next)]) await safe(dir, path);
  await mkdir(dir, { recursive: true });
  for (const path of Object.keys(before))
    if (!Object.hasOwn(next, path)) await rm(join(dir, path), { force: true });
  for (const [path, data] of Object.entries(decoded)) {
    if (JSON.stringify(before[path]) === JSON.stringify(next[path])) continue;
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), data);
  }
}

const state = (dir: string) => join(dir, '.zolvery');

async function stateDir(dir: string) {
  await safe(dir, '.zolvery/.gitignore');
  await mkdir(state(dir), { recursive: true });
  await writeFile(join(state(dir), '.gitignore'), '*\n');
  return state(dir);
}

/** Which draft on which server this folder pushes to. */
export interface Link {
  server: string;
  id: string;
  seq: number;
}

export async function readLink(dir: string): Promise<Link | null> {
  const text = await readFile(join(state(dir), 'link.json'), 'utf8').catch(() => null);
  if (!text) return null;
  try {
    const l = JSON.parse(text);
    return typeof l.id === 'string' && typeof l.server === 'string' ? l : null;
  } catch {
    return null;
  }
}

export async function writeLink(dir: string, link: Link) {
  await safe(dir, '.zolvery/link.json');
  await writeFile(join(await stateDir(dir), 'link.json'), `${JSON.stringify(link, null, 2)}\n`);
}

/** Gives local editors the kit's types. An existing tsconfig.json is kept. */
export async function writeTypes(dir: string, types: Record<string, string>) {
  const root = join(await stateDir(dir), 'types');
  await safe(dir, '.zolvery/types');
  await rm(root, { recursive: true, force: true });
  for (const [path, text] of Object.entries(types)) {
    if (path.startsWith('/lib/')) continue;
    const to = join(root, path);
    await mkdir(dirname(to), { recursive: true });
    await writeFile(to, text);
  }
  const config = {
    compilerOptions: {
      target: 'ES2022',
      lib: ['ES2023', 'DOM', 'DOM.Iterable'],
      module: 'ESNext',
      moduleResolution: 'bundler',
      jsx: 'react-jsx',
      strict: true,
      allowJs: true,
      resolveJsonModule: true,
      skipLibCheck: true,
      noEmit: true,
      types: [],
      paths: {
        zolvery: ['./types/node_modules/zolvery/index.d.ts'],
        'zolvery/test': ['./types/node_modules/zolvery/test.d.ts'],
        'zolvery/runtime': ['./types/node_modules/zolvery/runtime/index.d.ts'],
        vitest: ['./types/node_modules/vitest/index.d.ts'],
        react: ['./types/node_modules/@types/react/index.d.ts'],
        'react/*': ['./types/node_modules/@types/react/*'],
        'react-dom': ['./types/node_modules/@types/react-dom/index.d.ts'],
      },
    },
    include: ['../**/*', './types/assets.d.ts'],
    exclude: ['../node_modules'],
  };
  await safe(dir, '.zolvery/tsconfig.json');
  await writeFile(join(state(dir), 'tsconfig.json'), `${JSON.stringify(config, null, 2)}\n`);
  await writeFile(join(dir, 'tsconfig.json'), '{ "extends": "./.zolvery/tsconfig.json" }\n', {
    flag: 'wx',
  }).catch((e) => {
    if (e.code !== 'EEXIST') throw e;
  });
}
