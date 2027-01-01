// Reads the motion sensor for a game that asks for tilt gestures.
import {
  facing,
  holdOf,
  type TiltHold,
  type TiltNews,
  type TiltStatus,
  type TiltWant,
  tiltReader,
} from 'zolvery/runtime';
import { host } from './host';

type Sensor = { requestPermission?: () => Promise<string> };
const sensor = () => (globalThis as { DeviceOrientationEvent?: Sensor }).DeviceOrientationEvent;

/** How long to wait for a first reading. */
const WAIT = 700;
/** Least time before a dismissed question may open again. */
const AGAIN = 1500;

/** What this page has learned, so later frames needn't ask again. */
let known: TiltStatus | null = null;

const reading = (e: DeviceOrientationEvent) =>
  typeof e.beta === 'number' && typeof e.gamma === 'number' ? facing(e.beta, e.gamma) : null;

/** `some` when a reading arrives, `empty` when the browser reports no sensor, else `silent`. */
function listenFor(ms: number): Promise<'some' | 'empty' | 'silent'> {
  return new Promise((done) => {
    const end = (r: 'some' | 'empty' | 'silent') => {
      clearTimeout(timer);
      removeEventListener('deviceorientation', hear);
      done(r);
    };
    const hear = (e: DeviceOrientationEvent) => end(reading(e) === null ? 'empty' : 'some');
    const timer = setTimeout(() => end('silent'), ms);
    addEventListener('deviceorientation', hear);
  });
}

async function check(): Promise<TiltStatus> {
  if (known) return known;
  const s = sensor();
  if (!s || !isSecureContext || !matchMedia('(pointer: coarse)').matches) return 'none';
  const heard = await listenFor(WAIT);
  if (heard === 'some') known = 'ready';
  else if (heard === 'silent' && typeof s.requestPermission === 'function') known = 'ask';
  else known = 'none';
  return known;
}

/** Must be called straight from a press on this page, which is all iOS accepts. */
async function allowTilt(): Promise<TiltStatus> {
  const s = sensor();
  let said = 'denied';
  try {
    said = (await s?.requestPermission?.()) ?? 'denied';
  } catch {
    // The browser wouldn't ask. The player may try again.
    return 'ask';
  }
  if (said === 'denied') known = 'denied';
  else if (said === 'granted') known = (await listenFor(WAIT * 2)) === 'some' ? 'ready' : 'none';
  else known = 'ask';
  return known;
}

/** Longest the screen stays on for one request. */
const AWAKE = 10 * 60_000;

/** Keeps the screen on until the returned function is called. */
function keepAwake(most = 0): () => void {
  let lock: WakeLockSentinel | undefined;
  let over = false;
  navigator.wakeLock
    ?.request('screen')
    .then((l) => {
      if (over) void l.release().catch(() => undefined);
      else lock = l;
    })
    .catch(() => undefined);
  const rest = () => {
    over = true;
    clearTimeout(timer);
    void lock?.release().catch(() => undefined);
  };
  const timer = most ? setTimeout(rest, most) : undefined;
  return rest;
}

/** One frame's use of the sensor. `prompt` opens or closes the question to the player. */
export function tiltFor(
  tell: (what: TiltNews) => void,
  prompt: (answer: ((allow: boolean) => void) | null) => void,
) {
  let live = true;
  let on = false;
  let stop: (() => void) | null = null;
  let rest: (() => void) | null = null;
  let asking = false;
  let closed = Number.NEGATIVE_INFINITY;

  const start = () => {
    if (stop || !live) return;
    const read = tiltReader();
    let held: TiltHold = 'straight';
    const hear = (e: DeviceOrientationEvent) => {
      const up = reading(e);
      if (up === null) return;
      const hold = holdOf(e.beta!, e.gamma!);
      if (hold && hold !== held) {
        held = hold;
        tell(hold);
      }
      const g = read(up, performance.now());
      if (!g) return;
      // Whoever tips the screen usually can't see it.
      if (!host.feel?.(g === 'down' ? 'success' : 'warning'))
        navigator.vibrate?.(g === 'down' ? 60 : [40, 60, 40]);
      tell(g);
    };
    addEventListener('deviceorientation', hear);
    const rest = keepAwake();
    stop = () => {
      removeEventListener('deviceorientation', hear);
      rest();
      stop = null;
    };
  };

  const answer = (allow: boolean) => {
    if (!asking) return;
    asking = false;
    closed = performance.now();
    const asked = allow ? allowTilt() : Promise.resolve<TiltStatus>('ask');
    prompt(null);
    void asked.then((status) => {
      if (!live) return;
      tell(status);
      if (on && status === 'ready') start();
    });
  };

  return {
    async want(want: TiltWant): Promise<TiltStatus> {
      if (want === 'awake' || want === 'rest') {
        rest?.();
        rest = live && want === 'awake' ? keepAwake(AWAKE) : null;
        return known ?? 'none';
      }
      if (want === 'on') on = true;
      if (want === 'off') {
        on = false;
        stop?.();
      }
      const status = await check();
      if (!live) return 'none';
      if (want === 'ask' && status === 'ask' && !asking && performance.now() - closed > AGAIN) {
        asking = true;
        prompt(answer);
      }
      if (on && status === 'ready') start();
      return status;
    },
    stop() {
      live = false;
      stop?.();
      rest?.();
      if (asking) prompt(null);
    },
  };
}
