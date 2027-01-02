// What an area adds to finding and labeling targets on the board.
import type { MiniCueKind, MiniCues } from '../../mini/areas';
import type { MiniAction, MiniDescription } from '../../runtime/mini/describe';
import type { MiniFrame } from '../../runtime/mini/layout';
import type { Coord, CoordMemory, Coords, Edges } from '../coords';
import type { Found } from '../index';
import type { Sighting } from '../wire';

export interface LocateScene {
  frame: MiniFrame;
  desc: MiniDescription;
  seen: Sighting;
  /** This area's cues on the view. */
  cues: MiniCues[MiniCueKind];
  /** The spot a target was paired with. */
  spot(target: number): number | undefined;
}

/** Asked only for views that carry this area's cues. */
export interface LocateArea {
  name: MiniCueKind;
  /** Pairs targets with spots before the shared matching does. */
  pair?(s: LocateScene): Map<number, number> | null;
  /** Finds one action. Undefined leaves it to the shared matching. */
  find?(s: LocateScene, a: MiniAction, targets: number[], set: boolean): Found | null | undefined;
  /** Whether labels may be drawn, before the frame is asked. */
  labels?(cues: MiniCues[MiniCueKind], desc: MiniDescription): boolean;
  /** Prepares `memory` before the shared labels are worked out. */
  prepare?(s: LocateScene, memory: CoordMemory): void;
  /** Labels to add to those worked out, or a whole replacement. */
  coords?(
    s: LocateScene,
    base: Coords,
    memory: CoordMemory,
    edges?: Edges,
  ): Coord[] | Coords | null;
}
