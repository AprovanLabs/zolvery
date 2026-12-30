// Asks a game frame for a picture of itself. The host asks through the frame's
// `reveal` channel, and the frame answers with calls in parts. The host takes
// an answer only while it waits for one, and only as a JPEG.
import type { Outcome } from '../api';
import { BRIDGE_NAMESPACE, type BridgeCall, sendParts } from '../runtime/bridge';

export const BRIDGE_CAPTURE = 'capture';
const ASK = 'zolvery-capture:';
/** Base64 needs no escaping, so a part can fill most of a frame message. */
const PART = 15_000;
/** Largest picture a frame sends. */
export const FRAME_BYTES = 300 * 1024;
const MAX_CHARS = Math.ceil((FRAME_BYTES * 4) / 3) + 64;
const PREFIX = 'data:image/jpeg;base64,';

export interface CaptureAsk {
  id: string;
  scale: number;
  /** Six hex digits. */
  background: string;
}

export const askFor = (a: CaptureAsk) => `${ASK}${a.id}:${a.scale}:${a.background}`;

export function readAsk(text: string): CaptureAsk | null {
  if (!text.startsWith(ASK)) return null;
  const m = /^(\w{1,16}):([\d.]{1,6}):([0-9a-f]{6})$/.exec(text.slice(ASK.length));
  const scale = Number(m?.[2]);
  return m && scale > 0 && scale <= 3 ? { id: m[1], scale, background: m[3] } : null;
}

/** Frame side: sends the picture, or word that there is none. */
export async function answerAsk(
  call: (args: object) => Promise<unknown>,
  id: string,
  picture: string | null,
) {
  if (!picture) return void (await call({ id, failed: true }));
  let sent = 0;
  await sendParts(
    async (p) => {
      // Frames may send 60 messages a second, and the game needs some.
      if (++sent > 16) await new Promise((r) => setTimeout(r, 60));
      return call({ id, ...p });
    },
    picture.slice(PREFIX.length),
    PART,
  );
}

const NO: Outcome = { ok: false, reason: 'No picture was asked for' };

/** Host side for one frame. */
export function captureBridge(next: BridgeCall, reveal: (text: string) => void) {
  let n = 0;
  let open: {
    id: string;
    text: string;
    done: (picture: string | null) => void;
  } | null = null;

  const take = ({ id, at, part, last, failed }: Record<string, unknown>): Outcome => {
    if (!open || id !== open.id) return NO;
    if (failed === true) {
      open.done(null);
      return { ok: true };
    }
    if (
      at !== open.text.length ||
      typeof part !== 'string' ||
      !part ||
      open.text.length + part.length > MAX_CHARS ||
      !/^[A-Za-z0-9+/]+=*$/.test(part)
    ) {
      open.done(null);
      return NO;
    }
    open.text += part;
    if (last === true) open.done(PREFIX + open.text);
    return { ok: true };
  };

  return {
    call: ((namespace, operation, args) =>
      namespace === BRIDGE_NAMESPACE && operation === BRIDGE_CAPTURE
        ? take(args)
        : next(namespace, operation, args)) as BridgeCall,
    /** Resolves to a JPEG data URL, or null when the frame can't give one in time. */
    capture(scale: number, background: string, ms: number): Promise<string | null> {
      open?.done(null);
      return new Promise((resolve) => {
        const id = String(++n);
        const timer = setTimeout(() => done(null), ms);
        const done = (picture: string | null) => {
          clearTimeout(timer);
          if (open?.id === id) open = null;
          resolve(picture);
        };
        open = { id, text: '', done };
        reveal(askFor({ id, scale: Math.round(scale * 100) / 100, background }));
      });
    },
    close: () => open?.done(null),
  };
}
