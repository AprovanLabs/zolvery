// Kinds of play that voice control understands in ways of their own.
import type { MiniBoardCue } from './areas/board';
import type { MiniCouncilCue } from './areas/council';
import type { MiniInterludeCue } from './areas/interlude';
import type { MiniPathCue } from './areas/path';
import type { MiniTableCue } from './areas/table';

export * from './areas/board';
export * from './areas/council';
export * from './areas/interlude';
export * from './areas/path';
export * from './areas/table';
export { miniTable, miniTableAnswer, miniTableTool, miniTableWords } from './areas/table';

/**
 * Plain data on a view for the part of voice control that reads it. It stays
 * on the device and is never sent to a model.
 */
export interface MiniCues {
  board?: MiniBoardCue;
  path?: MiniPathCue;
  table?: MiniTableCue;
  council?: MiniCouncilCue;
  interlude?: MiniInterludeCue;
}

export type MiniCueKind = keyof MiniCues;
