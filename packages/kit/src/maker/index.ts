// Node-side tooling for making games.
import { type GameSource, type KitBuild, type PackedGame, packGame } from '../compile';
import type { Failed } from '../platform/editor';
import type { Executor } from '../runtime/rules';
import { problemsOf } from './check';

export * from './check';
export * from './scan';
export * from './source';
export * from './templates';

/** Builds a draft for the editor preview. */
export async function previewGame(
  files: GameSource,
  kit: KitBuild,
  executor: Executor,
  compiled?: () => Promise<void>,
  probe = false,
): Promise<PackedGame | Failed> {
  try {
    return await packGame(files, kit, executor, { preview: true, probe, compiled });
  } catch (e) {
    return { ok: false, problems: problemsOf(e, files) };
  }
}
export * from '../realtime/crosscheck';
export * from '../realtime/native';
export * from './clock';
export * from './topics';
