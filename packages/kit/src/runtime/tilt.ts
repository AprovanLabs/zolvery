// Tipping a handheld device forward or back. Frames can't read motion sensors,
// so the host reads them and passes on only the gestures it recognizes.

import { BRIDGE_NAMESPACE, type BridgeCall } from './bridge';

export const BRIDGE_TILT = 'tilt';
const TILT = 'tilt:';

/** `down` tips the screen toward the floor, `up` toward the ceiling. */
export type TiltGesture = 'down' | 'up';
/**
 * Which way the top of the device points while it is held up. `left` means it
 * was turned a quarter turn counterclockwise. It matters where the screen
 * itself is locked upright.
 */
export type TiltHold = 'straight' | 'left' | 'right';
/**
 * `none`: this device has no tilt. `ask`: the player must allow it first.
 * `ready`: gestures can be heard. `denied`: the player refused.
 */
export type TiltStatus = 'none' | 'ask' | 'ready' | 'denied';
/**
 * `check` finds the status, `ask` asks the player, `on` and `off` start and
 * stop gestures. `awake` and `rest` start and stop keeping the screen on.
 */
export type TiltWant = 'check' | 'ask' | 'on' | 'off' | 'awake' | 'rest';

const WANTS: readonly unknown[] = ['check', 'ask', 'on', 'off', 'awake', 'rest'];
const STATUSES: readonly unknown[] = ['none', 'ask', 'ready', 'denied'];
const HOLDS: readonly unknown[] = ['straight', 'left', 'right'];

/** The `reveal` id that tells a view of a gesture, a hold, or a new status. */
export const tiltNotice = (what: TiltNews) => `${TILT}${what}`;

export const isTiltStatus = (v: unknown): v is TiltStatus => STATUSES.includes(v);

export const isTiltHold = (v: unknown): v is TiltHold => HOLDS.includes(v);

/** Anything the host tells a view about tilt. */
export type TiltNews = TiltGesture | TiltStatus | TiltHold;

/** What a notice says, or null when it isn't about tilt. */
export function readTilt(id: unknown): TiltNews | null {
  if (typeof id !== 'string' || !id.startsWith(TILT)) return null;
  const what = id.slice(TILT.length);
  return what === 'up' || what === 'down' || isTiltStatus(what) || isTiltHold(what)
    ? (what as TiltNews)
    : null;
}

/** Adds the call through which a view asks for tilt gestures. */
export const tiltBridge =
  (next: BridgeCall, tilt: (want: TiltWant) => TiltStatus | Promise<TiltStatus>): BridgeCall =>
  (namespace, operation, args) => {
    if (namespace !== BRIDGE_NAMESPACE || operation !== BRIDGE_TILT)
      return next(namespace, operation, args);
    const want = WANTS.includes(args?.want) ? (args.want as TiltWant) : 'check';
    return Promise.resolve(tilt(want)).then((status) => ({ tilt: status }));
  };

const RAD = Math.PI / 180;

/**
 * How far the screen faces up, from 1 lying face up to -1 lying face down,
 * whichever way the device is turned. `beta` and `gamma` are in degrees, as
 * `deviceorientation` gives them.
 */
export const facing = (beta: number, gamma: number) => Math.cos(beta * RAD) * Math.cos(gamma * RAD);

/** How the device is held, or null while it lies too flat or sits between two ways. */
export function holdOf(beta: number, gamma: number): TiltHold | null {
  const x = -Math.cos(beta * RAD) * Math.sin(gamma * RAD);
  const y = Math.sin(beta * RAD);
  if (y > 0.8) return 'straight';
  if (x > 0.8) return 'left';
  if (x < -0.8) return 'right';
  return null;
}

/** Within about 25° of upright. */
const UPRIGHT = 0.42;
/** About 45° from upright. */
const TIPPED = 0.7;
/** Least milliseconds between gestures. */
const REST = 400;

/**
 * Turns readings into gestures. The device must be held upright before each
 * gesture, so one held tipped counts once. Some browsers send readings only
 * when they change, so a single reading is enough.
 */
export function tiltReader() {
  let armed = false;
  let last = Number.NEGATIVE_INFINITY;
  return (up: number, now: number): TiltGesture | null => {
    if (Math.abs(up) < UPRIGHT) armed = true;
    else if (armed && Math.abs(up) > TIPPED) {
      armed = false;
      if (now - last < REST) return null;
      last = now;
      return up > 0 ? 'up' : 'down';
    }
    return null;
  };
}
