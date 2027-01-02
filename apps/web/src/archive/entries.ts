// What every kind of series shares on the web.
import type { ReactNode } from 'react';
import type { Entitlement, EntryProgress, GameDetail, SeriesPage } from 'zolvery/platform';
import type { Manifest } from 'zolvery/runtime';
import { dailyOutcome } from '../boards/format';

/** How one kind of series is addressed, loaded, and worded. */
export interface SeriesView {
  /** The id of the mode that plays its entries. */
  id: string;
  label: string;
  exists(game: GameDetail): boolean;
  /** The page listing every entry. */
  page(slug: string): string;
  /** The address that plays one entry, and the query parameter holding its key. */
  play(slug: string, key: string): string;
  param: string;
  valid(key: string): boolean;
  /** The entitlement that opens locked entries, if one does. */
  unlock?: Entitlement;
  /** Where `POST` starts an entry and `DELETE` discards an unfinished one. */
  api(slug: string, key: string): string;
  load(slug: string, limit: number, cursor?: string): Promise<SeriesPage>;
  /** The cursor of a page that starts at `key`. */
  from(key: string): string;
  tile(key: string): ReactNode;
  /** An entry's name in a list. `grouped` when it sits under a group heading. */
  name(key: string, today: string, grouped: boolean): ReactNode;
  /** A short name inside a sentence. */
  short(key: string): string;
  /** Heading of the group an entry belongs to. */
  group?(key: string): string;
  words: {
    title: string;
    about: string;
    more: string;
    next: string;
    empty: [string, string];
    none: [string, string];
    missing: [string, string];
    locked: [string, string];
    /** Heads the offer to open locked entries. */
    offer: string;
    terms: string;
    waiting: string;
    resume(short: string): string;
    banner(short: string): string;
    finished: string;
  };
}

/** What the player did with that entry, if anything. */
export function entryStatus(
  { locked, played, replay }: EntryProgress,
  m: Manifest,
  finished = 'Replayed',
) {
  if (locked) return { detail: undefined, status: 'Locked', strong: false };
  if (replay?.status === 'open') return { detail: undefined, status: 'In progress', strong: true };
  if (played) return { detail: dailyOutcome(played.result, m), status: 'Played', strong: false };
  if (replay?.status === 'finished')
    return { detail: dailyOutcome(replay.result, m), status: finished, strong: false };
  return { detail: undefined, status: undefined, strong: false };
}

/** Runs of neighbouring entries under the same heading, keeping their order. */
export function groupBy<T>(items: T[], of: (item: T) => string): { title: string; items: T[] }[] {
  const out: { title: string; items: T[] }[] = [];
  for (const item of items) {
    const title = of(item);
    const last = out[out.length - 1];
    if (last?.title === title) last.items.push(item);
    else out.push({ title, items: [item] });
  }
  return out;
}
