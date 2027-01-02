// Totals features offer of how Zolvery is used. Insights sends them on. See ../insights/README.md.
import type { Traits } from 'zolvery/platform';
import { type App, serviceKey } from './app';

/** A stretch of time to total, `[from, to)`, and the platform day it covers. */
export interface Span {
  day: string;
  from: number;
  to: number;
}

/**
 * Sums that name no one. Several with the same `what`, `game`, and `about` are parts of
 * one total, each judged on its own players.
 */
export interface Total {
  /** What was counted, such as `entries`. */
  what: string;
  /** The game it concerns. Totals of games that aren't public are dropped. */
  game?: string;
  /** A few fixed labels. */
  about?: Traits;
  /**
   * How many players are behind the figures, or their ids so that players of several
   * games count once. Ids stay on the server. Unknown keeps the figures out of single games.
   */
  players?: number | readonly string[];
  figures: Record<string, number>;
  /**
   * Set when figures tell what players chose. Names the plain counts among them, the
   * only ones sent across all games while too few players are behind the rest.
   */
  plain?: readonly string[];
}

type Source = (span: Span) => Promise<Total[]>;
const SOURCES = serviceKey<Source[]>('totals');

/** Offers totals worked out from what a feature keeps. Call during setup. */
export function offerTotals({ services }: Pick<App, 'services'>, source: Source) {
  const all = services.find(SOURCES);
  if (all) all.push(source);
  else services.provide(SOURCES, [source]);
}

/** Every source offered so far. */
export const totalSources = ({ services }: Pick<App, 'services'>): readonly Source[] =>
  services.find(SOURCES) ?? [];
