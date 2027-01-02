// Checks what a view says about words and paths laid on a board.
import type { MiniPathCue } from '../../../mini/areas/path';
import { check, isInt, isObject } from '../../check';

export function checkPath(v: unknown): MiniPathCue {
  check(isObject(v), 'cues.path must be an object');
  check(isInt(v.cells, 1, 400), 'cues.path.cells must be 1 to 400');
  const out: MiniPathCue = { cells: v.cells };
  if (v.cols != null) {
    check(isInt(v.cols, 1, 20) && v.cells % v.cols === 0, 'cues.path.cols must divide its cells');
    out.cols = v.cols;
  }
  return out;
}
