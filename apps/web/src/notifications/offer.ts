// When to offer notifications. Each kind of moment offers them at one table,
// and turning the offer down rests every offer for a while.
import { useSyncExternalStore } from 'react';
import type { Table } from 'zolvery/platform';
import { recall, remember } from '../app/memory';

const QUIET = 'alerts.quiet';
const SHOWN = 'alerts.shown';
const REST_MS = 30 * 86_400_000;

/** Playing with another person, or having invited one. */
export type Moment = 'together' | 'invited';
type Shown = Partial<Record<Moment, { table: string; until: number }>>;

const listeners = new Set<() => void>();
let rev = 0;
const changed = () => {
  rev++;
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
/** Draws again when an offer is turned down. */
export const useQuiet = () => {
  useSyncExternalStore(subscribe, () => rev);
  return quiet();
};

// Stands in where storage is unavailable.
let hushed = 0;
let kept: Shown = {};

export const quiet = () => Math.max(hushed, recall<number>(QUIET) ?? 0) > Date.now();

/** Rests every offer on this device. */
export function hush() {
  hushed = Date.now() + REST_MS;
  remember(QUIET, hushed);
  changed();
}

const shown = (): Shown => {
  const s = recall<Shown>(SHOWN);
  return s && typeof s === 'object' ? s : kept;
};
const holder = (moment: Moment) => {
  const s = shown()[moment];
  return s && s.until > Date.now() ? s.table : null;
};

export function claim(moment: Moment, table: string) {
  if (holder(moment) === table) return;
  kept = { ...shown(), [moment]: { table, until: Date.now() + REST_MS } };
  remember(SHOWN, kept);
}

// The lobby whose offer stands in for its switch.
let standing: string | null = null;
/** Lets the offer in `table`'s lobby stand in for the switch there. */
export function standIn(table: string) {
  standing = table;
  changed();
  return () => {
    if (standing !== table) return;
    standing = null;
    changed();
  };
}
export const useStandsIn = (table: string) =>
  useSyncExternalStore(subscribe, () => standing === table);

const seated = (t: Table, me: string) => t.players.some((p) => p.id === me);
const others = (t: Table, me: string) => t.players.some((p) => p.id !== me);

/**
 * The moments a table could offer notifications for, the likeliest first.
 * `sent` says the player sent an invitation to it. Live games are played
 * together, so they ask before and after play and leave the board its room.
 */
export function momentsAt(t: Table, me: string | null, sent: boolean): Moment[] {
  if (!me || !seated(t, me)) return [];
  const invited: Moment[] = sent ? ['invited'] : [];
  if (t.status === 'waiting')
    return t.host !== me && others(t, me) ? [...invited, 'together'] : invited;
  const o = t.match?.observation;
  if (!o || o.me === null) return [];
  if (o.result || t.status === 'over')
    return others(t, me) || t.left.length > 0 ? ['together'] : [];
  if (!t.pace) return [];
  if (t.invitation?.open) return invited;
  return others(t, me) ? ['together'] : [];
}

/** The moment to offer notifications for at `table`. The first table to have one keeps it. */
export const offerAt = (moments: Moment[], table: string): Moment | null =>
  moments.find((m) => holder(m) === table) ?? moments.find((m) => !holder(m)) ?? null;
