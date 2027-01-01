// How tall a space a game view may fill. The host measures it around the frame.
import { BRIDGE_NAMESPACE, type BridgeCall } from './bridge';

/** A view that grows to fill its space asks how tall that space is. */
export const BRIDGE_ROOM = 'room';
const ROOM = 'room:';
const SHAPE = 'shape:';
/** The `reveal` id that tells a view its space changed. */
export const roomNotice = (height: number) => `${ROOM}${Math.round(height)}`;
/**
 * The `reveal` id that tells a view whether the host's window is taller than
 * wide. It travels apart from the height, which older views read alone.
 */
export const shapeNotice = (portrait: boolean) => `${SHAPE}${portrait ? 'tall' : 'wide'}`;
/** The height a notice or an answer gives, or 0 when it gives none. */
export function readRoom(v: unknown): number {
  const h =
    typeof v === 'string'
      ? v.startsWith(ROOM)
        ? Number(v.slice(ROOM.length))
        : 0
      : (v as { height?: unknown } | null)?.height;
  return typeof h === 'number' && Number.isFinite(h) && h > 0 ? Math.min(h, 4000) : 0;
}
/** Whether a notice or an answer says the window is taller than wide, if it says. */
export function readShape(v: unknown): boolean | null {
  if (v === shapeNotice(true)) return true;
  if (v === shapeNotice(false)) return false;
  const p = (v as { portrait?: unknown } | null)?.portrait;
  return typeof p === 'boolean' ? p : null;
}

/** Adds the call that tells a view how tall a space it has, and the shape of the window. */
export const roomBridge =
  (next: BridgeCall, room: () => number, portrait?: () => boolean): BridgeCall =>
  (namespace, operation, args) =>
    namespace === BRIDGE_NAMESPACE && operation === BRIDGE_ROOM
      ? {
          height: Math.max(0, Math.round(room())),
          ...(portrait ? { portrait: portrait() } : {}),
        }
      : next(namespace, operation, args);

/**
 * The input that tells a view its game is shown on a phone held sideways. It
 * travels with the match, so the first drawing already knows.
 */
export const LANDSCAPE = 'landscape';
/** Adds to a frame's inputs that it is shown sideways. */
export const withLandscape = (inputs: Record<string, unknown>, on: boolean) =>
  on ? { ...inputs, [LANDSCAPE]: true } : inputs;
