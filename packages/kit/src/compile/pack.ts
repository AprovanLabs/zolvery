import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { extname, join, relative, sep } from 'node:path';
import { type FrameDocument, frameDocument, manifestFor } from '@aprovan/patchwork/frame';
import { BRIDGE_NAMESPACE } from '../runtime/bridge';
import { DEBUG_NAMESPACE, VIEW_CONSOLE } from '../runtime/debug';
import type { Manifest } from '../runtime/protocol';
import { type DataFiles, ExecError, type Executor, sandboxRules } from '../runtime/rules';
import { DATA_DIR } from './data';
import {
  type CompiledGame,
  CompileError,
  compileGame,
  type earlierRules,
  frameKit,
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

/** Reads a game folder from disk, without its data files. See `readData`. */
export async function readGame(dir: string): Promise<GameSource> {
  const files: GameSource = {};
  for (const e of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const path = relative(dir, join(e.parentPath, e.name)).split(sep).join('/');
    if (path.split('/').some((p) => p.startsWith('.') || p === 'node_modules')) continue;
    if (path.startsWith(`${DATA_DIR}/`)) continue;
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
  /** Files kept outside the bundle. */
  data: DataFiles;
  /** The same rules as earlier compilers built them, without a summary. */
  earlier?: string;
}

export interface PackOptions {
  /** Builds a frame that forwards console output to the editor. */
  preview?: boolean;
  /** Adds the layout probe to a preview frame. */
  probe?: boolean;
  /** Runs after compiling and before the rules run. */
  compiled?: () => Promise<void>;
  /** Files kept outside the bundle. Only first-party games have them. */
  data?: DataFiles;
  /** From `earlierRules`, to build the same rules the earlier way too. */
  earlier?: Awaited<ReturnType<typeof earlierRules>>;
}

/** Compiles a game, reads its manifest in the sandbox, and builds its frame. */
export async function packGame(
  files: GameSource,
  kit: KitBuild,
  executor: Executor,
  { preview = false, probe = false, compiled, data = {}, earlier }: PackOptions = {},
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
  const out: CompiledGame = await compileGame(source, kit, data);
  const before = earlier && (await earlier(source, !!out.realtime, data));
  await compiled?.();
  let manifest: Manifest;
  try {
    manifest = await sandboxRules(executor, out.rules).call('describe', {});
  } catch (e) {
    if (e instanceof ExecError && e.kind === 'busy') throw e;
    throw new CompileError([{ message: (e as Error).message }]);
  }
  if (manifest.realtime && !out.realtime)
    throw new CompileError([
      { message: 'Write `realtime: { rate, maxSteps, tick }` out in the game definition' },
    ]);
  let frame: FrameDocument;
  const tint = manifest.teams
    ? `require("zolvery/view").colorByTeam(${manifest.teams.length});\n`
    : '';
  const shared = frameKit(kit.frame, out.uses);
  try {
    frame = frameDocument({
      runtime: preview && probe && kit.probe ? [shared.runtime, kit.probe] : shared.runtime,
      code: tint + (preview ? VIEW_CONSOLE + out.view : out.view),
      css: shared.css + out.css,
      manifest: manifestFor(
        manifest.name,
        preview ? [BRIDGE_NAMESPACE, DEBUG_NAMESPACE] : [BRIDGE_NAMESPACE],
      ),
      imports: VIEW_IMPORTS,
      // Published frames never change, and only those can be kept offline.
      cache: !preview,
    });
  } catch (e) {
    throw new CompileError([{ message: (e as Error).message }]);
  }
  const hash = createHash('sha256').update(frame.hash).update(out.rules);
  // Data is served under the version, so other data makes another version.
  for (const key of Object.keys(data).sort()) hash.update(`\n${key}:${data[key]}`);
  const version = hash.digest('hex').slice(0, 32);
  return {
    version,
    manifest,
    rules: out.rules,
    frame,
    guide,
    icon,
    data,
    ...(before ? { earlier: before } : {}),
  };
}
