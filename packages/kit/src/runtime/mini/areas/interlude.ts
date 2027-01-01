// Checks what a view says about screens between rounds.
import type { Json } from '../../../api';
import type { MiniInterludeCue } from '../../../mini/areas/interlude';
import { copy } from '../../check';
import { CUE_CHARS } from './limits';

export const checkInterlude = (v: unknown): MiniInterludeCue =>
  copy<Exclude<Json, null>>(v, 'cues.interlude', CUE_CHARS);
