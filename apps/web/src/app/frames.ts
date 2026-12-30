// Frames kept on a separate frame origin for offline play.
import { type FrameCache, FrameCacheError, openFrameCache } from '@aprovan/patchwork/host';
import { FRAME_CACHE } from 'zolvery/platform';

/** What a player hears when a saved game's frame is gone from this device. */
export const FRAME_LOST = 'The saved copy of this game is missing. Connect to get it back.';

let opened: FrameCache | undefined;

/** The cache of one frame origin. Null when this page can't use one. */
export function frameCache(origin: string | null | undefined): FrameCache | null {
  if (!origin || origin === location.origin) return null;
  if (opened?.origin !== origin) {
    try {
      opened = openFrameCache({ origin, path: FRAME_CACHE });
    } catch {
      return null;
    }
  }
  return opened;
}

export const cacheFailure = (e: unknown) => (e instanceof FrameCacheError ? e.code : null);
