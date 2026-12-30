// How tall a space a game view may fill. The host measures it around the frame.
import { BRIDGE_NAMESPACE, type BridgeCall } from './bridge';

/** A view that grows to fill its space asks how tall that space is. */
export const BRIDGE_ROOM = 'room';
const ROOM = 'room:';
/** The `reveal` id that tells a view its space changed. */
export const roomNotice = (height: number) => `${ROOM}${Math.round(height)}`;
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

/** Adds the call that tells a view how tall a space it has. */
export const roomBridge =
  (next: BridgeCall, room: () => number): BridgeCall =>
  (namespace, operation, args) =>
    namespace === BRIDGE_NAMESPACE && operation === BRIDGE_ROOM
      ? { height: Math.max(0, Math.round(room())) }
      : next(namespace, operation, args);
