// Checks what a view says about words and paths laid on a board.
import type { Json } from '../../../api';
import type { MiniPathCue } from '../../../mini/areas/path';
import { copy } from '../../check';
import { CUE_CHARS } from './limits';

export const checkPath = (v: unknown): MiniPathCue =>
  copy<Exclude<Json, null>>(v, 'cues.path', CUE_CHARS);
