// Links between installs of the iPhone app and players, so that the server can
// act when a parent withdraws consent. Nothing here carries anyone's age.

/** The App Store's id for the iPhone app. */
export const IOS_APP_ID = 6854994250;

/** Days a suspended player is kept before being deleted. */
export const SUSPENDED_DAYS = 30;
/** When a player suspended at `at` is deleted. */
export const suspendedUntil = (at: number) => at + SUSPENDED_DAYS * 86_400_000;

/** Apple's steps for ending a Sign in with Apple connection by hand. */
export const APPLE_DISCONNECT = 'https://support.apple.com/102571';

/** `POST /api/app/transaction`. The body holds this field alone. */
export interface LinkInstall {
  /** StoreKit's signed `AppTransaction`, as the app received it. */
  jws: string;
}

export interface LinkedInstall {
  /** False when the transaction names no install. */
  linked: boolean;
}

/** A player shut out after consent was withdrawn, in `GET /api/suspensions`. */
export interface Suspension {
  id: string;
  name: string;
  guest: boolean;
  at: number;
  /** When the player will be deleted unless restored first. */
  until: number;
}

/** `GET /api/suspensions`. */
export interface Suspensions {
  players: Suspension[];
  /**
   * Deletions held back because too many came due at once. `POST /api/suspensions/release`
   * with `{ through }` lets them go ahead.
   */
  held: { count: number; through: number } | null;
}
