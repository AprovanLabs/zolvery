// The cues a view carries for kinds of play that voice control understands.
import type { MiniBoardCue } from './areas/board';
import type { MiniCouncilCue } from './areas/council';
import type { MiniInterludeCue } from './areas/interlude';
import type { MiniPathCue } from './areas/path';
import type { MiniTableCue } from './areas/table';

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
