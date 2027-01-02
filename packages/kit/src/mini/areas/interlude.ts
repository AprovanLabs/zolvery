// Helpers for screens between rounds.
import type { Json } from '../../api';

/** What a view tells voice control about screens between rounds. Plain data. */
export type MiniInterludeCue = Exclude<Json, null>;
