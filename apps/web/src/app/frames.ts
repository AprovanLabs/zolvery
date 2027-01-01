// Frames kept on a separate frame origin for offline play, and frames loaded ahead of their match.
import {
  DEFAULT_LIMITS,
  type Frame,
  type FrameCache,
  FrameCacheError,
  type FrameOptions,
  mountFrame,
  openFrameCache,
  parseMessage,
} from '@aprovan/patchwork/host';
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

/** Longest a frame waits for its match before it is let go. */
const HOLD_MS = 30 * 60_000;

/** A copy of a message that can be delivered again, or null where the browser can't make one. */
function again({ data, origin, source }: MessageEvent): MessageEvent | null {
  let copy: MessageEvent;
  try {
    copy = new MessageEvent('message', { data, origin, source });
  } catch {
    // Firefox refuses a cross-origin window in the constructor.
    copy = new MessageEvent('message', { data, origin });
    Object.defineProperty(copy, 'source', { value: source });
  }
  return copy.source === source ? copy : null;
}

/**
 * Mounts a frame whose match doesn't exist yet. The document loads, and its
 * code runs only once `start` gives it inputs. Patchwork starts a frame as
 * soon as it loads, so this holds back the greeting until then, which works
 * for frames stored by any build. `ready` fails if the frame starts anyway.
 */
export function mountHeld(o: Omit<FrameOptions, 'inputs' | 'limits'>) {
  let frame: Frame | undefined;
  let held: MessageEvent | undefined;
  let open = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let give: (why: Error) => void = () => {};
  const late = new Promise<never>((_, no) => {
    give = no;
  });
  const sender = o.cache ? o.cache.origin : 'null';
  let greeted = false;
  // Added before Patchwork's own listener, so it hears the greeting first.
  const gate = (e: MessageEvent) => {
    if (!frame || e.source !== frame.iframe.contentWindow || e.origin !== sender) return;
    if (e.data?.type === 'cache-hello') greeted = true;
    if (open) return;
    if (parseMessage(e.data)?.type !== 'ready') return;
    e.stopImmediatePropagation();
    held ??= e;
  };
  addEventListener('message', gate);
  const shut = () => {
    open = true;
    held = undefined;
    clearTimeout(timer);
  };
  try {
    frame = mountFrame({ ...o, limits: { readyMs: HOLD_MS } });
  } catch (e) {
    removeEventListener('message', gate);
    throw e;
  }
  const made = frame;
  const unmount = () => {
    shut();
    removeEventListener('message', gate);
    made.unmount();
  };
  const ready = Promise.race([
    made.ready.then(() => {
      clearTimeout(timer);
      removeEventListener('message', gate);
      if (!open) throw new Error('The frame started early');
    }),
    late,
  ]).catch((e) => {
    unmount();
    throw e;
  });
  ready.catch(() => {});
  return {
    frame: { ...made, ready, unmount } satisfies Frame,
    /** False when this frame can't be started and another should take its place. */
    start(inputs: Record<string, unknown>): boolean {
      if (open) return false;
      const greeting = held && again(held);
      if (greeting === null) return false;
      shut();
      made.update(inputs);
      timer = setTimeout(
        () =>
          give(
            o.cache && !greeted
              ? new FrameCacheError('unreachable', 'The frame cache is out of reach')
              : new Error('The widget took too long to start'),
          ),
        DEFAULT_LIMITS.readyMs,
      );
      if (greeting) dispatchEvent(greeting);
      return true;
    },
  };
}
