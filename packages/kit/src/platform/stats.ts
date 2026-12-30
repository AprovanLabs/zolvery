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
  /** Matches played on players' devices, counted anonymously. */
  practice: PlayCount;
  /** The last 14 days, oldest first. */
  days: StatsDay[];
  /** Most recent first. */
  recent: GameError[];
}

/** `POST /api/games/:slug/activity`. Anonymous counts from a player's browser. */
export type Activity =
  | { kind: 'start' | 'finish' }
  | { kind: 'error'; source: 'rules' | 'view'; message: string; version: string };
