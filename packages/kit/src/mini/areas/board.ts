// Helpers for large boards and ciphers.
import type { Json } from '../../api';

/** What a view tells voice control about large boards and ciphers. Plain data. */
export type MiniBoardCue = Exclude<Json, null>;
