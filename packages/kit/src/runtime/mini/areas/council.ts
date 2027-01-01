// Checks what a view says about statements and votes in hidden-role games.
import type { Json } from '../../../api';
import type { MiniCouncilCue } from '../../../mini/areas/council';
import { copy } from '../../check';
import { CUE_CHARS } from './limits';

export const checkCouncil = (v: unknown): MiniCouncilCue =>
  copy<Exclude<Json, null>>(v, 'cues.council', CUE_CHARS);
