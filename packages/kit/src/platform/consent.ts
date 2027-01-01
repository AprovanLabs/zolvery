// Links between installs of the iPhone app and players, so that the server can
// act when a parent withdraws consent. Nothing here carries anyone's age.

/** The App Store's id for the iPhone app. */
export const IOS_APP_ID = 6854994250;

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
}
