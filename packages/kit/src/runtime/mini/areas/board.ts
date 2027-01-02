// Checks what a view says about large boards and ciphers.
import type { Json } from '../../../api';
import type { MiniBoardCue } from '../../../mini/areas/board';
import { copy } from '../../check';
import { CUE_CHARS } from './limits';

export const checkBoard = (v: unknown): MiniBoardCue =>
  copy<Exclude<Json, null>>(v, 'cues.board', CUE_CHARS);
