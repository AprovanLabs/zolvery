// How a maker's game is doing.

export interface PlayCount {
  plays: number;
  finished: number;
}

/** Totals for one game. `GET /api/stats` maps draft ids to these. */
export interface StatsSummary extends PlayCount {
  errors: number;
}

export interface StatsDay extends StatsSummary {
  day: string;
}

export interface GameError {
  message: string;
  /** `rules` failed in the game's rules, `view` in its view. */
  source: 'rules' | 'view';
  count: number;
  lastAt: number;
  /** Number of the version it last happened on. */
  version: number | null;
}

/** `GET /api/stats/:id` */
export interface StatsDetail extends StatsSummary {
  /** Matches the server ran. */
  ranked: PlayCount & { players: number };
  /** Matches played on players' devices, as their browsers counted them. */
  practice: PlayCount;
  /** The last 14 days, oldest first. */
  days: StatsDay[];
  /** Most recent first. */
  recent: GameError[];
}

/**
 * `POST /api/games/:slug/activity`. Counts from a player's browser. `resume`
 * marks a match continued from before and adds to no count.
 */
export type Activity =
  | { kind: 'start' | 'resume' | 'finish' }
  | { kind: 'error'; source: 'rules' | 'view'; message: string; version: string };
