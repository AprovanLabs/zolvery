// Checks what a view says about crowded tables and maps.
import type { Json } from '../../../api';
import type { MiniTableCue } from '../../../mini/areas/table';
import { copy } from '../../check';
import { CUE_CHARS } from './limits';

export const checkTable = (v: unknown): MiniTableCue =>
  copy<Exclude<Json, null>>(v, 'cues.table', CUE_CHARS);
