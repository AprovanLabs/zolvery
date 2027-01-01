// What a shared link shows in a chat, and the short links that lead there.

import { isDay } from '../runtime/check';
import type { Summary } from '../summary';
import { type TableBrief, tablePath } from './tables';

export type { Sketch, SketchCell, SketchPiece, Summarizer, Summary } from '../summary';

export const PREVIEW_SIZE = { width: 1200, height: 630 } as const;

/**
 * Where a table stands, in what any spectator may know. The players, turn,
 * and result come from the table, and the rest from the game's own `Summary`.
 * A link preview's words and picture both come from this.
 */
export interface MatchSummary extends Omit<Summary, 'scores' | 'board'> {
  /** The game's name. */
  game: string;
  /**
   * `invite` while seats wait for someone to accept, `playing`, `over` with
   * a result, or `ended` without one.
   */
  phase: 'invite' | 'playing' | 'over' | 'ended';
  /** The host's name. */
  host: string;
  /** In seat order once a match has begun. */
  players: {
    name: string;
    score?: number;
    /** True while this player may move. */
    turn?: true;
    won?: true;
    /** True for a seat still waiting for someone. */
    open?: true;
  }[];
  /** Moves made so far. */
  moves: number;
  /** Present when every player is on one side. */
  coop?: true;
  /** Present once the match is over. No winners is a draw, unless the result is `coop`. */
  result?: {
    winners: number[];
    label?: string;
    forfeit?: number;
    coop?: 'won' | 'lost' | 'done';
  };
}

/**
 * `GET /api/preview?path=<path and query>`. The same words and picture that
 * messengers read from the page, for clients that draw their own cards.
 * Always built from what an anonymous visitor may see.
 */
export interface LinkPreview {
  /** `site` for pages with nothing particular to show, including private games. `browse` for a category or tag. `entry` for one shared entry. */
  kind: 'site' | 'game' | 'table' | 'browse' | 'place' | 'entry';
  title: string;
  description: string;
  /** Absolute address of the page. */
  url: string;
  image: { url: string; width: number; height: number; alt: string };
  /** Present for a table. */
  table?: TableBrief;
  /** Present for a table. */
  summary?: MatchSummary;
}

/** Names one moment of one match, so each shared move has a link of its own. */
export const turnKey = (match: string, seq: number) => `${match.slice(0, 8)}.${seq}`;

/** A link to a table as it stood after `seq` moves. It always opens the live table. */
export const turnPath = (id: string, match: string, seq: number) =>
  `${tablePath(id)}?turn=${turnKey(match, seq)}`;

/**
 * The short link to share for a table: `/t/:id`, or `/t/:id/:turn` for one
 * moment of a match. It holds the table's whole id and opens `tablePath`.
 */
export function sharePath(id: string, match?: string, seq = 0) {
  const path = `/t/${encodeURIComponent(id)}`;
  if (match === undefined) return path;
  const mark = match
    .replace(/[^a-z0-9]/gi, '')
    .slice(0, 3)
    .toLowerCase();
  return `${path}/${mark}${seq.toString(36)}`;
}

/** The table a link leads to in either form. `path` is that link without anything else. */
export function readTableLink(
  pathname: string,
  search = '',
): { id: string; short: boolean; path: string } | null {
  const [page, raw, moment, ...rest] = pathname.split('/').filter(Boolean);
  const short = page === 't';
  if (!raw || rest.length || !(short || (page === 'table' && moment === undefined))) return null;
  let id: string;
  try {
    id = decodeURIComponent(raw);
  } catch {
    return null;
  }
  if (short)
    return {
      id,
      short,
      path: sharePath(id) + (moment && /^[a-z0-9]{1,8}$/.test(moment) ? `/${moment}` : ''),
    };
  const turn = new URLSearchParams(search).get('turn') ?? '';
  return {
    id,
    short,
    path: tablePath(id) + (/^[\w-]{1,8}\.\d{1,6}$/.test(turn) ? `?turn=${turn}` : ''),
  };
}

/** One player's place on a leaderboard, as a shared link names it. */
export interface PlaceLink {
  game: string;
  board: string;
  player: string;
  /** A day in the period shown. Absent for boards that never end. */
  day?: string;
}

/** The link to share for a place near the top. It opens that leaderboard. */
export function placePath({ game, board, player, day }: PlaceLink) {
  const q = new URLSearchParams({ board, player });
  if (day) q.set('day', day);
  return `/boards/${encodeURIComponent(game)}?${q}`;
}

/** The place a link names, or null for any other link. */
export function readPlaceLink(pathname: string, search = ''): PlaceLink | null {
  const [page, raw, ...rest] = pathname.split('/').filter(Boolean);
  if (page !== 'boards' || !raw || rest.length) return null;
  const q = new URLSearchParams(search);
  const board = q.get('board');
  const player = q.get('player');
  const day = q.get('day');
  if (!board || !player || player.length > 64) return null;
  try {
    return {
      game: decodeURIComponent(raw),
      board,
      player,
      ...(isDay(day) ? { day } : {}),
    };
  } catch {
    return null;
  }
}
