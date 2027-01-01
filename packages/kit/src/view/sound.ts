// Gathers the sounds a view asks for and passes them to the host, which plays them.
import { useEffect, useLayoutEffect, useRef } from 'react';
import type { Observation } from '../api';
import { BRIDGE_NAMESPACE } from '../runtime/bridge';
import {
  BRIDGE_SOUND,
  delayOf,
  forceOf,
  isMaterial,
  isSoundName,
  type LoopCall,
  type LoopSound,
  type Material,
  pitchOf,
  SHAPED,
  SOUND_LIMITS,
  type Sound,
  type SoundBatch,
  type SoundCall,
} from '../runtime/sound';
import { onEnded } from './ending';
import { attended, soundOn, watchPreferences } from './prefer';

export interface Ask {
  force?: number;
  pitch?: number;
  delay?: number;
  material?: Material;
  /** Where it happens, to find the material there. */
  at?: Element | null;
}

type Waiting = SoundCall & { due: number };

/** Milliseconds within which two of one sound are one. */
const SAME = 70;
/** Milliseconds within which sounds belong to one moment. */
const MOMENT = 500;
/** The most of one sound in a moment. */
const MOST = 4;
const ONCE = new Set<Sound>([
  'roll',
  'deal',
  'sweep',
  'nope',
  'good',
  'bad',
  'turn',
  'win',
  'lose',
  'draw',
]);
const ANSWERS = new Set<Sound>(['good', 'bad']);
const RESULTS = new Set<Sound>(['win', 'lose', 'draw']);

/** Thins out sounds asked for together. */
export function merge<T extends SoundCall>(calls: readonly T[]): T[] {
  const out: T[] = [];
  const sorted = [...calls].sort((a, b) => a.delay - b.delay);
  const result = sorted.find((c) => RESULTS.has(c.name));
  for (const c of sorted) {
    if (c.name === 'tap' && sorted.some((o) => o.name !== 'tap')) continue;
    if (result && ANSWERS.has(c.name) && result.delay - c.delay < 400) continue;
    const kin = out.filter(
      (o) => o.name === c.name && o.pitch === c.pitch && c.delay - o.delay < MOMENT,
    );
    if (kin.length >= (ONCE.has(c.name) ? 1 : MOST)) continue;
    const twin = kin.find((o) => c.delay - o.delay < SAME);
    if (twin) {
      twin.force = Math.max(twin.force, c.force);
      continue;
    }
    out.push({ ...c });
  }
  return out.slice(0, SOUND_LIMITS.batch);
}

let waiting: Waiting[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
let busy = false;
let sent = -Infinity;
let wake = false;
let woke = -Infinity;
const warmed = new Set<string>();
let warming: string[] = [];
const loops = new Map<object, LoopCall>();
let loopsSent = '[]';
let hushed = false;
let sink: ((b: SoundBatch) => unknown) | null = null;

const now = () => (typeof performance === 'undefined' ? Date.now() : performance.now());
const calm = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Whether sounds asked for now can be heard. */
export const audible = () => (sink !== null || attended()) && soundOn();

/** Sends sounds somewhere else, for tests. */
export function listenTo(to: ((b: SoundBatch) => unknown) | null) {
  sink = to;
  waiting = [];
  clearTimeout(timer);
  timer = undefined;
  busy = false;
  sent = -Infinity;
  warmed.clear();
  warming = [];
  loops.clear();
  loopsSent = '[]';
}

function send(b: SoundBatch): unknown {
  if (sink) return sink(b);
  const tools = (globalThis as { tools?: any }).tools;
  return tools?.[BRIDGE_NAMESPACE]?.[BRIDGE_SOUND](b);
}

function soon(ms = 0) {
  if (timer !== undefined || busy) return;
  timer = setTimeout(flush, Math.max(ms, sent + SOUND_LIMITS.gap - now()));
}

const round = (n: number, by = 100) => Math.round(n * by) / by;

const playing = () => (soundOn() ? [...loops.values()].slice(0, SOUND_LIMITS.loops) : []);

function flush() {
  timer = undefined;
  const t = now();
  const b: SoundBatch = { play: [] };
  const fresh = waiting
    .filter((c) => t - c.due <= SOUND_LIMITS.late)
    .map(({ due, ...c }) => ({ ...c, delay: Math.round(Math.max(0, due - t)) }));
  waiting = [];
  if (soundOn()) b.play = merge(fresh);
  const going = playing();
  const sig = JSON.stringify(going);
  if (sig !== loopsSent) {
    loopsSent = sig;
    b.loops = going;
  }
  if (warming.length && soundOn()) b.warm = warming.splice(0, SOUND_LIMITS.warm);
  if (wake) {
    b.wake = true;
    wake = false;
  }
  if (!b.play.length && !b.loops && !b.warm && !b.wake) return;
  sent = t;
  busy = true;
  let over = false;
  const done = () => {
    if (over) return;
    over = true;
    busy = false;
    if (
      waiting.length ||
      wake ||
      (warming.length && soundOn()) ||
      loopsSent !== JSON.stringify(playing())
    )
      soon();
  };
  // A call the frame dropped never answers.
  const guard = setTimeout(done, 1000);
  Promise.resolve()
    .then(() => send(b))
    .catch(() => undefined)
    .then(() => {
      clearTimeout(guard);
      done();
    });
}

/** The material declared around `el`, or by the first thing on screen that declares one. */
export function materialAt(el?: Element | null): Material | undefined {
  if (typeof document === 'undefined') return undefined;
  const from = el
    ? (el.closest('[data-material]') ?? el.querySelector('[data-material]'))
    : document.querySelector('[data-material]');
  const m = from?.getAttribute('data-material');
  return isMaterial(m) ? m : undefined;
}

/** Asks for a sound. Sounds asked for in the same moment are merged. */
export function sound(name: Sound | null | undefined | false, o: Ask = {}) {
  if (!name || hushed || !isSoundName(name) || !audible()) return;
  if (typeof document !== 'undefined' && document.hidden) return;
  const delay = delayOf(o.delay);
  const material = SHAPED.includes(name)
    ? isMaterial(o.material)
      ? o.material
      : materialAt(o.at)
    : undefined;
  if (waiting.length >= 64) return;
  waiting.push({
    name,
    force: round(forceOf(o.force)),
    pitch: round(pitchOf(o.pitch), 10),
    delay,
    due: now() + delay,
    ...(material && material !== 'wood' && { material }),
  });
  if (name !== 'tap') heard = now();
  soon();
}

/** A delay that follows an animation, and none when nothing moves. */
export const lag = (ms: number) => (calm() ? 0 : ms);

/** Has the host get sounds ready before they are needed. */
export function warm(names: Iterable<string | undefined | null>) {
  if (!sink && !attended()) return;
  for (const n of names) {
    if (!isSoundName(n) || n === 'wood' || warmed.has(n) || warmed.size > 200) continue;
    warmed.add(n);
    warming.push(n);
  }
  if (warming.length) soon();
}

/** Keeps a loop going under `key` until `force` is 0. */
export function loop(key: object, name: LoopSound, force: number, pitch = 0) {
  const f = round(forceOf(force), 20);
  const p = round(pitchOf(pitch), 2);
  const was = loops.get(key);
  if (!f || !isSoundName(name)) {
    if (!was) return;
    loops.delete(key);
  } else {
    if (was && was.name === name && was.force === f && was.pitch === p) return;
    loops.set(key, { name, force: f, pitch: p });
  }
  if (audible()) soon();
}

let opened = -Infinity;
/** True just after a match already under way was opened again. */
export const reopened = () => now() < opened;

let pressed = -Infinity;
/** Whether the player pressed something lately. */
export const byHand = () => now() - pressed < 2500;

let tapping: ReturnType<typeof setTimeout> | undefined;
let heard = -Infinity;
/** Notes that a press led somewhere, so its fallback tap stays quiet. */
export function answered() {
  heard = now();
  clearTimeout(tapping);
}

/** A quiet tap for a press that makes no other sound. */
function tap(at: Element) {
  clearTimeout(tapping);
  const t = now();
  tapping = setTimeout(() => {
    if (heard < t - 50) sound('tap', { at });
  }, 40);
}

/** What a finished match sounds like to whoever plays on this device. */
export function resultSound(
  { result, seats }: Pick<Observation, 'result' | 'seats'>,
  run = false,
): Sound {
  const winners = result?.winners ?? [];
  const mine = seats.filter((s) => s.local);
  if (result?.coop) {
    if (!mine.length || result.forfeit !== undefined || result.coop === 'done') return 'end';
    return result.coop === 'won' ? 'win' : 'lose';
  }
  // A solo run that simply ends is scored, and nobody lost it.
  if (seats.length === 1) return winners.length ? 'win' : run ? 'end' : 'lose';
  if (!winners.length || winners.length === seats.length) return 'draw';
  if (mine.length !== 1) return 'draw';
  return winners.includes(mine[0].seat) ? 'win' : 'lose';
}

const PRESSABLE =
  'button, [role="button"], [role="switch"], [role="checkbox"], [role="radio"], summary, select';

/** Sounds every match has: presses, turns arriving online, and the result. */
export function useMatchSounds(o: Observation, pending: () => number, run = false) {
  const was = useRef<{ seq: number; over: boolean; mine: boolean; since: number } | null>(null);
  const ending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef(o);
  latest.current = o;
  const mine = o.me !== null && o.turn.includes(o.me);

  if (!was.current) opened = o.seq > 0 ? now() + 600 : -Infinity;
  // Stepping back or starting over is silent for this commit.
  if (was.current && o.seq < was.current.seq && !hushed) {
    hushed = true;
    setTimeout(() => {
      hushed = false;
    }, 60);
  }

  // The result sounds when the page shows it, after whatever `useHold` waits for.
  useLayoutEffect(
    () => onEnded(() => sound(resultSound(latest.current, run), { delay: 120 })),
    [run],
  );

  useLayoutEffect(() => {
    const old = was.current;
    const over = !!o.result;
    was.current = {
      seq: o.seq,
      over,
      mine,
      since: old && old.mine === mine ? old.since : now(),
    };
    if (!old) return;
    if (o.seq !== old.seq) answered();
    clearTimeout(ending.current);
    if (o.seq < old.seq) return;
    if (!over && mine && !old.mine && now() - old.since > 1500) {
      const online = o.seats.some((s) => !s.local && !s.bot);
      if (online) ending.current = setTimeout(() => sound('turn', { delay: pending() }), 30);
    }
  }, [o.seq, !!o.result, mine]);

  useEffect(() => {
    if (!attended()) return;
    const press = () => {
      pressed = now();
      if (pressed - woke > 2000 && soundOn()) {
        woke = pressed;
        wake = true;
        soon();
      }
    };
    const click = (e: Event) => {
      const el = (e.target as Element | null)?.closest?.(PRESSABLE);
      if (el) tap(el);
    };
    const scan = () =>
      warm(
        [...document.querySelectorAll('[data-material]')].map((e) =>
          e.getAttribute('data-material'),
        ),
      );
    const first = setTimeout(scan, 100);
    const off = watchPreferences(() => {
      if (!soundOn()) waiting = [];
      soon();
    });
    document.addEventListener('pointerdown', press, true);
    document.addEventListener('pointerup', press, true);
    document.addEventListener('keydown', press, true);
    document.addEventListener('click', click, true);
    return () => {
      off();
      clearTimeout(first);
      clearTimeout(tapping);
      clearTimeout(ending.current);
      loops.clear();
      soon();
      document.removeEventListener('pointerdown', press, true);
      document.removeEventListener('pointerup', press, true);
      document.removeEventListener('keydown', press, true);
      document.removeEventListener('click', click, true);
    };
  }, []);
}
