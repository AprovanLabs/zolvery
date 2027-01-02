// Asks the areas whose cues a view carries.
import type { MiniCues } from '../../mini/areas';
import { AREAS, type LocateArea } from './index';

export function areasOf(cues: MiniCues | undefined): [LocateArea, MiniCues[keyof MiniCues]][] {
  return cues ? AREAS.flatMap((a) => (cues[a.name] == null ? [] : [[a, cues[a.name]]])) : [];
}

/** An area that fails leaves things to the shared matching. */
export function safely<T>(fn: () => T, otherwise: T): T {
  try {
    return fn();
  } catch (e) {
    console.error(e);
    return otherwise;
  }
}
