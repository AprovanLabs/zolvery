import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { extname, join, relative, sep } from 'node:path';
import { type FrameDocument, frameDocument, manifestFor } from '@zolvery/frame/frame';
import { BRIDGE_NAMESPACE } from '../runtime/bridge';
import type { Manifest } from '../runtime/protocol';
import { type Executor, sandboxRules } from '../runtime/rules';
import {
  type CompiledGame,
  CompileError,
  compileGame,
  type GameSource,
  type KitBuild,
  VIEW_IMPORTS,
} from './index';

const ICONS: Record<string, string> = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
};
const TEXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.json', '.txt', '.css', '.md', '.svg']);

/** Reads a game folder from disk. */
export async function readGame(dir: string): Promise<GameSource> {
  const files: GameSource = {};
  for (const e of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const path = relative(dir, join(e.parentPath, e.name)).split(sep).join('/');
    if (path.split('/').some((p) => p.startsWith('.') || p === 'node_modules')) continue;
    const data = await readFile(join(dir, path));
    files[path] = TEXT.has(extname(path)) ? data.toString() : data;
  }
  return files;
}

export interface PackedGame {
  version: string;
  manifest: Manifest;
  rules: string;
  frame: FrameDocument;
  guide: string | null;
  icon: { type: string; data: string | Uint8Array } | null;
}

/** Compiles a game, reads its manifest in the sandbox, and builds its frame. */
export async function packGame(
  files: GameSource,
  kit: KitBuild,
  executor: Executor,
): Promise<PackedGame> {
  const source: GameSource = {};
  let guide: string | null = null;
  let icon: PackedGame['icon'] = null;
  for (const [path, body] of Object.entries(files)) {
    const ext = extname(path);
    if (path === 'rules.md') guide = String(body);
    else if (path === `icon${ext}` && ICONS[ext]) icon = { type: ICONS[ext], data: body };
    else if (!/\.test\.[jt]sx?$/.test(path) && ext !== '.md') source[path] = body;
  }
  const out: CompiledGame = await compileGame(source, kit);
  let manifest: Manifest;
  try {
    manifest = await sandboxRules(executor, out.rules).call('describe', {});
  } catch (e) {
    throw new CompileError([{ message: (e as Error).message }]);
  }
  const frame = frameDocument({
    runtime: kit.runtime,
    code: out.view,
    css: kit.css + out.css,
    manifest: manifestFor(manifest.name, [BRIDGE_NAMESPACE]),
    imports: VIEW_IMPORTS,
  });
  const version = createHash('sha256')
    .update(frame.hash)
    .update(out.rules)
    .digest('hex')
    .slice(0, 32);
  return { version, manifest, rules: out.rules, frame, guide, icon };
}
