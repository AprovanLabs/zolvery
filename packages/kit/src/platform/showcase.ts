// Entries of judged boards seen outside their round: shared links, showcases,
// and challenges. Nothing done there changes a ranking.
import type { Json } from '../api';
import { dealOf } from '../runtime/manifest';
import type { Manifest, VoteManifest } from '../runtime/protocol';
import type { RoundInfo } from './boards';
import { isJudged, partsOf, placesShown } from './judging';

/** Why a link to an entry was shared: by its author before or after results, or by someone else. */
export const SHARE_KINDS = ['entry', 'result', 'fan'] as const;
export type ShareKind = (typeof SHARE_KINDS)[number];
export const isShareKind = (v: unknown): v is ShareKind =>
  (SHARE_KINDS as readonly unknown[]).includes(v);

const LINK = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:-([0-9a-f]{16}))?$/;

/** The entry a link names. `key` opens an entry whose round is still sealed. */
export function readEntryLink(link: unknown): { id: string; key?: string } | null {
  const m = typeof link === 'string' ? LINK.exec(link) : null;
  return m ? { id: m[1], ...(m[2] ? { key: m[2] } : {}) } : null;
}

export const entryLink = (id: string, key?: string) => (key ? `${id}-${key}` : id);

/** The page of one entry. `ref` says how it was shared. */
export const entryPath = (link: string, ref?: ShareKind) => `/e/${link}${ref ? `?ref=${ref}` : ''}`;

/** The link in the address of an entry's page. */
export function entryLinkAt(pathname: string): string | null {
  const [page, link, ...rest] = pathname.split('/').filter(Boolean);
  return page === 'e' && !rest.length && readEntryLink(link) ? link : null;
}

/** The series whose matches each play one entry. */
export const CHALLENGES = 'challenge';

/** The board whose entries can each be played on their own. */
export function challengeBoard(
  m: Pick<Manifest, 'daily' | 'boards' | 'realtime'>,
): VoteManifest | undefined {
  const b = m.daily && !m.realtime ? dealOf(m) : undefined;
  return isJudged(b) ? b : undefined;
}

/** Shared links a browser remembers and sends along when it starts a match. */
export const ARRIVALS_KEPT = 10;

/** One entry outside its round. */
export interface ShownEntry {
  id: string;
  /** Names the entry in its page's address and under `/api/entries/`. */
  link: string;
  /**
   * For a playable entry the viewer hasn't played, only its preview. For a
   * split entry, the same holds until they answer.
   */
  entry: Json;
  player: string;
  name: string;
  /** The first day of its round. */
  day: string;
  /**
   * How others judged it. Absent for a split entry until answered, for a
   * playable one until played, and otherwise while results are sealed.
   */
  votes?: number;
  sum?: number;
  /** The viewer's answer to a split entry, or their judgment of one dealt to them. */
  mine: number | null;
  /** True when the viewer can play this entry on its own. */
  playable?: true;
  /** True once the viewer has played it. */
  played?: true;
  /** True when the viewer liked it. */
  liked?: true;
}

/**
 * `GET /api/entries/:link`. `POST .../like` with `{ on }` and `POST .../answer`
 * with `{ value }` answer the same. `StartMatch.challenge` plays one.
 * `POST .../withdraw` takes the author's own entry down for good.
 */
export interface SharedEntry extends ShownEntry {
  game: string;
  board: VoteManifest;
  round: RoundInfo;
  /** Present for its author. */
  own?: true;
  /** How many people liked it. Only its author hears. */
  likes?: number;
  /** Its place, when that is worth telling. */
  place?: { rank: number; total: number };
}

/** `POST /api/entries/:link/arrive`, sent once by whoever opened a shared link. */
export interface Arrival {
  ref?: ShareKind;
}

/** `GET /api/games/:slug/boards/:board/showcase` */
export interface Showcase {
  entries: ShownEntry[];
}

/** `GET /api/arrivals`. Visits through shared links over recent days, for moderators. */
export interface ArrivalTotals {
  days: number;
  rows: { game: string; name: string; kind: ShareKind; visits: number }[];
}

/** `GET /api/showcase/review`. What waits for moderators, and the games that take entries. */
export interface EntryDesk {
  /** Top entries waiting for review before a showcase shows them. */
  waiting: ReviewedEntry[];
  games: { game: string; name: string; paused: boolean; board: VoteManifest }[];
}

export interface ReviewedEntry {
  id: string;
  game: string;
  name: string;
  board: VoteManifest;
  player: string;
  author: string;
  /** The first day of its round. */
  day: string;
  entry: Json;
  votes: number;
  sum: number;
}

/** `POST /api/showcase/review` decides whether a showcase may show these entries. */
export interface EntryReview {
  entries: string[];
  show: boolean;
}

/** `POST /api/games/:slug/pause` stops or resumes entries and judging in a game. */
export interface EntryPause {
  paused: boolean;
}

/** `GET /api/games/:slug/boards/:board/sheet?day=` lists one round's entries for moderators. */
export interface EntrySheet {
  day: string;
  prompt?: Json;
  entries: (Omit<ReviewedEntry, 'game' | 'name' | 'board' | 'day'> & {
    state?: 'hidden' | 'held';
    reports: number;
    /** Whether a moderator approved it for the showcase. */
    shown?: boolean;
  })[];
  /** True when the round holds more than this. */
  more?: true;
}

/** The band, such as 25 for the top quarter, that a place below the numbered ones falls in. */
export const bandOf = (rank: number, total: number): number | undefined =>
  [10, 25, 50].find((x) => (rank / total) * 100 <= x);

/** A place worth sharing, such as "#3 of 40" or "Top 10% of 400". */
export function sharedStanding(rank: number, total: number): string | null {
  const shown = placesShown(total);
  if (!shown || rank < 1) return null;
  const of = total.toLocaleString('en-US');
  if (rank <= shown) return `#${rank} of ${of}`;
  const band = bandOf(rank, total);
  return band ? `Top ${band}% of ${of}` : null;
}

/** An entry's words on one line. */
export function entryLine(e: Json | undefined): string {
  const p = partsOf(e);
  const body = p.text || p.lines?.filter(Boolean).join(' / ') || p.choices?.join(' or ');
  return [p.title, body].filter(Boolean).join(': ') || p.caption || '';
}
