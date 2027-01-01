// Guests who play at casual tables with only a name.
import type { OpenTable } from './tables';

/** Days a guest lasts before their name and results are deleted. */
export const GUEST_DAYS = 7;
/** Days a guest lasts after each move they make. */
export const GUEST_ACTIVE_DAYS = 30;
/** The most days a guest lasts in all. */
export const GUEST_MAX_DAYS = 90;

/**
 * `POST /api/tables/:id/guest`. Creates a guest and seats them at a casual
 * table. Answers with the `Table` and sets a session cookie.
 */
export interface JoinAsGuest {
  name: string;
  /** The version of the terms the guest accepts by joining. */
  terms: number;
}

/**
 * `POST /api/tables/guest`. Creates a guest and opens a casual, unhurried
 * table they host. Answers with the `Table` and sets a session cookie.
 */
export type OpenAsGuest = JoinAsGuest & Pick<OpenTable, 'game' | 'settings' | 'players' | 'preset'>;

/** Where the browser goes to sign in, or to create an account, and come back to `next`. */
export const authPath = (next = '/') => `/api/auth/signin?${new URLSearchParams({ next })}`;
