// Helpers for statements and votes in hidden-role games.
import type { Json } from '../../api';

/** What a view tells voice control about statements and votes in hidden-role games. Plain data. */
export type MiniCouncilCue = Exclude<Json, null>;
