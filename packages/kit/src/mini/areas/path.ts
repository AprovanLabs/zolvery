// Helpers for words and paths laid on a board.
import type { Json } from '../../api';

/** What a view tells voice control about words and paths laid on a board. Plain data. */
export type MiniPathCue = Exclude<Json, null>;
