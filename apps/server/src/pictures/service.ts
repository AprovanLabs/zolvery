import { serviceKey } from '../core/app';

/** One uploaded picture as moderation sees it. */
export interface HeldPicture {
  id: string;
  player: string;
  /** True while a moderator keeps it off. */
  hidden: boolean;
  /** False once its owner deleted a picture a moderator had removed. */
  stored: boolean;
}

/** Pixels along each edge of the copy kept for drawing, as `pixels()` returns it. */
export const PIXELS_SIDE = 192;

/** Profile pictures, offered by the `pictures` feature. */
export interface PictureService {
  /**
   * The id of the picture everyone sees for this player, or null. Each upload
   * has a new id, so it can go into a cache key. `picturePath(id)` is its address.
   */
  of(player: string): Promise<string | null>;
  /**
   * The pixels of a public picture as square RGB rows, `side` pixels along each
   * edge, ready for `Canvas.paste()`. Defaults to `PIXELS_SIDE`, the size of the
   * copy stored at upload, which costs one inflate. Ask only for the few a
   * drawing shows. Null once the picture is no longer public or can't be read.
   */
  pixels(id: string, side?: number): Promise<Buffer | null>;
  /** For moderation: the picture with this id, removed or not. */
  find(id: string): Promise<HeldPicture | null>;
  /** Takes a picture down and keeps its owner from adding another, or undoes that. */
  setHidden(id: string, hidden: boolean): Promise<boolean>;
}
export const PICTURES = serviceKey<PictureService>('pictures');
