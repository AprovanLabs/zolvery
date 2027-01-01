// Profile pictures players choose for themselves.

export const PICTURE = {
  /** Pixels along each side of every stored picture. */
  side: 240,
  /** Bytes of one upload, a PNG. Enough for a picture that doesn't compress. */
  bytes: 240 * 1024,
  /** Players one lookup may ask about. */
  batch: 50,
} as const;

/** The address of one picture. Each upload has an id of its own. */
export const picturePath = (id: string) => `/api/pictures/${encodeURIComponent(id)}.png`;

/**
 * `GET /api/pictures?players=<id>,<id>` answers with the picture id of each
 * player whose picture the viewer may see. Others are left out.
 */
export type Pictures = Record<string, string>;

/** `GET /api/account/picture`, and the answer of both changes below. */
export interface OwnPicture {
  /** The id of the picture others see, or null. */
  picture: string | null;
  /** True while a moderator keeps this player's pictures off. */
  removed?: true;
}

/**
 * `POST /api/account/picture`, allowed by `account.picture`, sets or replaces it.
 * `POST /api/account/picture/remove` takes it down.
 */
export interface NewPicture {
  /** A PNG in base64, `PICTURE.side` pixels square. */
  image: string;
}

/** The base64 inside a data URL, as uploads carry it. */
export const base64Of = (dataUrl: string) => dataUrl.slice(dataUrl.indexOf(',') + 1);

/** The letter an avatar shows for someone without a picture. */
export const initial = (name: string) => [...name.trim()][0]?.toUpperCase() ?? '?';
