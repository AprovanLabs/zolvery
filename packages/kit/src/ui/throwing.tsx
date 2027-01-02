// Controls for throwing by hand on a surface a game draws itself.
import {
  type PointerEvent as Press,
  type ReactNode,
  useEffect,
  useReducer,
  useRef,
  useState,
} from 'react';
import type { Point } from '../play/physics';
import { useKeys } from './keys';
import { still } from './motion';

/** Options of `useThrow`. `G` is whatever the game keeps about one press. */
export interface ThrowOptions<G> {
  /** Whether this player can throw now. */
  live: boolean;
  /** Skips the play being shown. Leave out when there is nothing to skip. */
  onSkip?: () => void;
  /** Milliseconds after `fired()` in which another press is taken for an accident. Defaults to 400. */
  guard?: number;
  /** Whether `guard` holds off the keys that skip too. */
  guardKeys?: boolean;
  /** Whether reaching the surface by keyboard sets `keyed` at once. */
  showOnFocus?: boolean;
  /** Starts a press. Return what to keep about it, or nothing to ignore it. */
  onPress: (e: Press<Element>) => G | null | undefined;
  /** Follows the press. */
  onMove?: (grip: G, e: Press<Element>) => void;
  /** Ends the press. `cancelled` is true when the browser took the pointer away. */
  onRelease: (grip: G, e: Press<Element>, cancelled: boolean) => void;
  /** Hears that a press was dropped without ending, as when `live` turns off. */
  onDrop?: () => void;
  /** Hears keys while `live`. Return true when a key was handled. */
  onKey?: (key: string, e: KeyboardEvent) => boolean | void;
}

/** Props to spread on the surface players throw from. */
export interface ThrowSurface {
  tabIndex: number;
  onFocus: (e: { currentTarget: Element }) => void;
  onPointerDown: (e: Press<Element>) => void;
  onPointerMove: (e: Press<Element>) => void;
  onPointerUp: (e: Press<Element>) => void;
  onPointerCancel: (e: Press<Element>) => void;
  onLostPointerCapture: (e: Press<Element>) => void;
  onContextMenu: (e: { preventDefault(): void }) => void;
}

/** What `useThrow` gives. */
export interface ThrowControls<G> {
  /** Spread on the `<svg>` or `<div>` players throw from. */
  bind: ThrowSurface;
  /** Whether the player is aiming by keyboard. */
  keyed: boolean;
  setKeyed: (on: boolean) => void;
  /** Replaces what is kept about the press under way. */
  regrip: (grip: G) => void;
  /** Drops the press under way and calls `onDrop`. */
  drop: () => void;
  /** Call when a throw leaves. Ends the press and holds off accidental skips. */
  fired: () => void;
}

/**
 * The shared part of throwing by hand, for a surface `ShotTable` doesn't
 * suit. Follows one finger or mouse at a time, hears keys, and skips a play
 * being shown on a press, Enter, Space, or Escape.
 */
export function useThrow<G>(o: ThrowOptions<G>): ThrowControls<G> {
  const { live, onSkip, guard = 400 } = o;
  const latest = useRef(o);
  latest.current = o;
  const held = useRef<{ id: number; grip: G } | null>(null);
  const firedAt = useRef(-Infinity);
  const [keyed, setKeyed] = useState(false);

  // A second press right after throwing is an accident.
  const settled = () => performance.now() - firedAt.current > guard;

  useEffect(() => {
    if (live) return;
    held.current = null;
    latest.current.onDrop?.();
  }, [live]);

  useKeys(
    live
      ? (key, e) => {
          if (o.onKey?.(key, e) !== true) return;
          setKeyed(true);
          return true;
        }
      : onSkip
        ? (key) => {
            if (key !== 'Enter' && key !== ' ' && key !== 'Escape') return;
            if (!o.guardKeys || settled()) onSkip();
            return true;
          }
        : undefined,
  );

  const end = (e: Press<Element>, cancelled: boolean) => {
    const h = held.current;
    if (!h || h.id !== e.pointerId) return;
    held.current = null;
    o.onRelease(h.grip, e, cancelled);
  };

  return {
    bind: {
      tabIndex: live ? 0 : -1,
      onFocus: (e) => {
        if (live && o.showOnFocus && e.currentTarget.matches(':focus-visible')) setKeyed(true);
      },
      onPointerDown: (e) => {
        if (!live) {
          if (onSkip && settled()) onSkip();
          return;
        }
        if (e.button !== 0 || held.current) return;
        const grip = o.onPress(e);
        if (grip === null || grip === undefined) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        held.current = { id: e.pointerId, grip };
        setKeyed(false);
      },
      onPointerMove: (e) => {
        if (held.current?.id === e.pointerId) o.onMove?.(held.current.grip, e);
      },
      onPointerUp: (e) => end(e, false),
      onPointerCancel: (e) => end(e, true),
      onLostPointerCapture: (e) => end(e, true),
      onContextMenu: (e) => e.preventDefault(),
    },
    keyed,
    setKeyed,
    regrip: (grip) => {
      if (held.current) held.current.grip = grip;
    },
    drop: () => {
      held.current = null;
      latest.current.onDrop?.();
    },
    fired: () => {
      firedAt.current = performance.now();
      held.current = null;
    },
  };
}

/** How an aim wanders along one axis: the share and speed of a slower wave, then of a faster one. */
export type DriftWave = [share: number, slow: number, rest: number, fast: number];

const WAVES: [DriftWave, DriftWave] = [
  [0.62, 4.6, 0.38, 8.2],
  [0.62, 3.8, 0.38, 7.4],
];

/** Where an unsteady aim has wandered `t` seconds in, each way within -1 to 1. */
export function driftAt(t: number, seed: number, waves: [DriftWave, DriftWave] = WAVES): Point {
  const a = seed * 2.4;
  const [[kx, sx, rx, fx], [ky, sy, ry, fy]] = waves;
  return [
    kx * Math.sin(t * sx + a) + rx * Math.sin(t * fx + a * 1.7),
    ky * Math.sin(t * sy + a * 0.6 + 1) + ry * Math.sin(t * fy + a * 2.3),
  ];
}

/** Options of `useDrift`. */
export interface DriftOptions {
  /** The path across and down. */
  waves?: [DriftWave, DriftWave];
  /** Picks the path, such as the number of the throw. Leave out to pick with `next()`. */
  seed?: number;
  /**
   * Whether the aim keeps wandering while `<Drifting>` is away, and `now()`
   * reads the moment it is asked. Otherwise it moves only while drawn.
   */
  always?: boolean;
}

/** An unsteady aim, from `useDrift`. */
export interface Drift {
  /** Where the aim has wandered now, each way within -1 to 1. */
  now: () => Point;
  /** Moves to the next path, or to the one `seed` picks. */
  next: (seed?: number) => void;
}

const clocks = new WeakMap<Drift, (stamp?: number) => void>();

/**
 * An unsteady aim for throwing games, so the moment of release matters. Draw
 * it with `<Drifting>`. It slows a little for players who ask for less motion.
 */
export function useDrift({ waves = WAVES, seed, always = false }: DriftOptions = {}): Drift {
  const c = useRef({ t: 0, seed: 1, before: 0, pace: 1, began: 0 }).current;
  if (always && !c.began) c.began = performance.now();
  const drift: Drift = {
    now: () => {
      const t = always ? ((performance.now() - c.began) / 1000) * (still() ? 0.7 : 1) : c.t;
      return driftAt(t, seed ?? c.seed, waves);
    },
    next: (to) => {
      c.seed = to ?? c.seed + 1;
    },
  };
  clocks.set(drift, (stamp) => {
    if (stamp === undefined) {
      c.pace = still() ? 0.7 : 1;
      c.before = performance.now();
      return;
    }
    c.t += (Math.min(100, Math.max(0, stamp - c.before)) / 1000) * c.pace;
    c.before = stamp;
  });
  return drift;
}

/** Redraws `children` every frame with where `drift` has wandered. */
export function Drifting({
  drift,
  children,
}: {
  drift: Drift;
  children: (at: Point) => ReactNode;
}) {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  const latest = useRef(drift);
  latest.current = drift;
  useEffect(() => {
    clocks.get(latest.current)?.();
    let id = requestAnimationFrame(function frame(stamp) {
      clocks.get(latest.current)?.(stamp);
      tick();
      id = requestAnimationFrame(frame);
    });
    return () => cancelAnimationFrame(id);
  }, []);
  return <>{children(drift.now())}</>;
}
