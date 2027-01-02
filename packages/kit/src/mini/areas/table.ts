// Helpers for crowded tables and maps.
import type { Json } from '../../api';

/** What a view tells voice control about crowded tables and maps. Plain data. */
export type MiniTableCue = Exclude<Json, null>;
