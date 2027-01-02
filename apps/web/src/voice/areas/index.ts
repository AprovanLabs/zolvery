import { board } from './board';
import { council } from './council';
import { interlude } from './interlude';
import { path } from './path';
import { table } from './table';
import type { VoiceArea } from './types';

export type * from './types';

/** Asked in this order. */
export const AREAS: readonly VoiceArea[] = [board, path, table, council, interlude];
