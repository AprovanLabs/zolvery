// Guests who join a casual table with only a name.

/** Days a guest lasts before their name and results are deleted. */
export const GUEST_DAYS = 7;

/**
 * `POST /api/tables/:id/guest`. Creates a guest and seats them at a casual
 * table. Answers with the `Table` and sets a session cookie.
 */
export interface JoinAsGuest {
  name: string;
  /** The version of the terms the guest accepts by joining. */
  terms: number;
}

/** Where the browser goes to sign in, or to create an account, and come back to `next`. */
export const authPath = (next = '/') => `/api/auth/signin?${new URLSearchParams({ next })}`;
