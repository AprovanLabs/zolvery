// What analytics says about a game, so play and returns can be compared across kinds of games.
import {
  type GameSummary,
  isBroad,
  isCategory,
  isLength,
  isTag,
  playersOf,
  type Traits,
} from 'zolvery/platform';
import { counts, hasTables, matchKinds } from '../runtime/manifest';
import { facts, kinds } from './likeness';

/** The share of players who liked a game, in bands that can be compared. */
export const likedBand = (percent: number | undefined) =>
  percent === undefined
    ? 'unrated'
    : percent >= 90
      ? '90-100'
      : percent >= 75
        ? '75-89'
        : percent >= 50
          ? '50-74'
          : '0-49';

/** Public marks a game may carry beside `liked`. */
type Marked = GameSummary & { trending?: number; topRated?: number };

/** Traits of a public game, read from its listing and rules. */
export function traitsOf(g: GameSummary): Traits {
  const m = g.manifest;
  const f = facts(g);
  const who = playersOf(m);
  const tags = (g.meta?.tags ?? []).filter(isTag);
  const reachable = matchKinds(m);
  const boards = (m.boards ?? []).filter((b) => reachable.some((k) => counts(b, k)));
  const scored = boards.filter((b) => b.kind === 'score');
  const voted = boards.some((b) => b.kind === 'votes');
  const marks = g as Marked;
  return {
    game: g.slug,
    category: isCategory(g.meta?.category) ? g.meta.category : 'none',
    tag: kinds(g)[0] ?? 'none',
    tags,
    styles: tags.filter(isBroad),
    length: isLength(g.meta?.length) ? g.meta.length : 'none',
    maker: g.ownerId === null ? 'house' : 'community',
    remix: !!g.parent,
    players: f.solo && f.multiplayer ? 'both' : f.solo ? 'solo' : 'multiplayer',
    max_players: who.max,
    in_person: who.inPerson,
    teams: who.teams,
    coop: !!m.coop,
    realtime: f.realtime,
    has_daily: f.daily,
    has_bots: !!m.hasBot && m.seats.max > 1,
    has_online: hasTables(m),
    has_leaderboard: scored.length > 0,
    has_voting: voted,
    leaderboard: scored.length
      ? scored.some((b) => b.kind === 'score' && b.source === 'score')
        ? 'score'
        : 'time'
      : voted
        ? 'votes'
        : 'none',
    leaderboards: scored.length,
    liked_band: likedBand(g.liked),
    ...(g.liked === undefined ? {} : { liked: g.liked }),
    trending: !!marks.trending,
    top_rated: !!marks.topRated,
  };
}
