// Controls for throwing upward: flick with a finger or mouse, or aim with
// the arrow keys and time a sweeping meter with Space or Enter.
import { type PointerEvent, useEffect, useRef, useState } from 'react';
import { useKeys } from 'zolvery';
import {
  FEEL,
  type Flick,
  type FlickFeel,
  leanSoFar,
  readFlick,
  sweepPower,
  type Trace,
} from './flick';

export interface FlickOptions {
  /** Takes each flick. Leave out while this player can't throw. */
  onFlick?: (flick: Flick) => void;
  /** Called when a stroke was too slow or short to count. */
  onMiss?: () => void;
  /** Called on a press while `onFlick` is left out. */
  onSkip?: () => void;
  /** Widest lean either way. */
  lean: number;
  /** How much of a stroke's lean carries into the throw. */
  gain?: number;
  feel?: Partial<FlickFeel>;
}

/** What the controls show while a throw is prepared. */
export interface Aiming {
  lean: number;
  /** Power on the keyboard's meter, or null. */
  power: number | null;
  /** How far the stroke has carried, in reaches. */
  push: number;
  keys: boolean;
}

const ACTS = [' ', 'Enter'];

export function useFlick({ onFlick, onMiss, onSkip, lean, gain = 1, feel }: FlickOptions) {
  const live = !!onFlick;
  const box = useRef<HTMLDivElement>(null);
  const held = useRef<{ id: number; trace: Trace[]; feel: FlickFeel } | null>(null);
  const [stroke, setStroke] = useState<Aiming | null>(null);
  const [keys, setKeys] = useState(false);
  const [aimed, setAimed] = useState(0);
  const [meter, setMeter] = useState<number | null>(null);
  const charging = useRef<{ at: number; down: boolean } | null>(null);
  const fired = useRef(-1000);
  const latest = useRef({ onFlick, aimed });
  latest.current = { onFlick, aimed };

  const fit = (v: number) => Math.max(-lean, Math.min(lean, v));
  const calm =
    typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const period = calm ? 1.8 : 1.2;
  const level = () =>
    charging.current ? sweepPower((performance.now() - charging.current.at) / 1000, period) : 0;

  const stop = () => {
    charging.current = null;
    setMeter(null);
  };
  const fire = (f: Flick) => {
    fired.current = performance.now();
    stop();
    latest.current.onFlick?.({ lean: fit(f.lean), power: f.power });
  };

  useEffect(() => {
    if (live) return;
    held.current = null;
    setStroke(null);
    charging.current = null;
    setMeter(null);
  }, [live]);

  useEffect(() => {
    // Keeps a quick stroke from scrolling or flinging the page.
    const el = box.current;
    if (!el) return;
    const still = (e: TouchEvent) => {
      if (latest.current.onFlick && e.cancelable) e.preventDefault();
    };
    el.addEventListener('touchstart', still, { passive: false });
    el.addEventListener('touchmove', still, { passive: false });
    return () => {
      el.removeEventListener('touchstart', still);
      el.removeEventListener('touchmove', still);
    };
  }, []);

  const sweeping = meter !== null;
  useEffect(() => {
    if (!sweeping) return;
    let id = requestAnimationFrame(function tick() {
      if (!charging.current) return;
      setMeter(level());
      id = requestAnimationFrame(tick);
    });
    // Holding the key and letting go throws too.
    const up = (e: KeyboardEvent) => {
      const c = charging.current;
      if (!c || !ACTS.includes(e.key) || !c.down) return;
      c.down = false;
      if (performance.now() - c.at > 300) fire({ lean: latest.current.aimed, power: level() });
    };
    addEventListener('keyup', up);
    return () => {
      cancelAnimationFrame(id);
      removeEventListener('keyup', up);
    };
  }, [sweeping]);

  const skip = () => {
    // A second press right after throwing is an accident.
    if (performance.now() - fired.current > 700) onSkip?.();
  };

  useKeys(
    live
      ? (key, e) => {
          const step = lean * (e.shiftKey ? 0.02 : 0.08);
          if (key === 'ArrowLeft' || key === 'a') setAimed((v) => fit(v - step));
          else if (key === 'ArrowRight' || key === 'd') setAimed((v) => fit(v + step));
          else if (key === 'Escape' && charging.current) stop();
          else if (ACTS.includes(key)) {
            if (charging.current) fire({ lean: aimed, power: level() });
            else {
              charging.current = { at: performance.now(), down: true };
              setMeter(0);
            }
          } else return;
          setKeys(true);
          return true;
        }
      : onSkip
        ? (key) => {
            if (!ACTS.includes(key) && key !== 'Escape') return;
            skip();
            return true;
          }
        : undefined,
  );

  const follow = (e: PointerEvent) => {
    const h = held.current!;
    const many = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const m of many.length ? many : [e.nativeEvent]) {
      const prev = h.trace[h.trace.length - 1];
      if (m.clientX === prev.x && m.clientY === prev.y) continue;
      h.trace.push({ t: m.timeStamp, x: m.clientX, y: m.clientY });
    }
    if (h.trace.length > 240) h.trace.splice(0, h.trace.length - 240);
    return h;
  };
  const drop = () => {
    held.current = null;
    setStroke(null);
  };

  const bind = {
    ref: box,
    tabIndex: live ? 0 : -1,
    onFocus: (e: { currentTarget: HTMLElement }) => {
      if (live && e.currentTarget.matches(':focus-visible')) setKeys(true);
    },
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      if (!live) return skip();
      if (e.button !== 0 || held.current) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      const tall = e.currentTarget.getBoundingClientRect().height;
      held.current = {
        id: e.pointerId,
        trace: [{ t: e.timeStamp, x: e.clientX, y: e.clientY }],
        feel: {
          ...FEEL,
          // A mouse moves slower than a thumb.
          ...(e.pointerType === 'mouse' ? { fast: FEEL.fast * 0.8 } : {}),
          reach: Math.max(360, Math.min(560, tall)),
          ...feel,
        },
      };
      setKeys(false);
      stop();
      setStroke({ lean: 0, power: null, push: 0, keys: false });
    },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
      if (held.current?.id !== e.pointerId) return;
      const h = follow(e);
      const low = Math.max(...h.trace.map((p) => p.y));
      setStroke({
        lean: fit((leanSoFar(h.trace) ?? 0) * gain),
        power: null,
        push: (low - e.clientY) / h.feel.reach,
        keys: false,
      });
    },
    onPointerUp: (e: PointerEvent<HTMLDivElement>) => {
      if (held.current?.id !== e.pointerId) return;
      const h = follow(e);
      drop();
      const f = readFlick(h.trace, e.timeStamp, h.feel);
      if (f) fire({ lean: f.lean * gain, power: f.power });
      else onMiss?.();
    },
    onPointerCancel: drop,
    onLostPointerCapture: drop,
    onContextMenu: (e: { preventDefault: () => void }) => e.preventDefault(),
  };

  const aiming: Aiming | null = !live
    ? null
    : (stroke ?? (keys ? { lean: aimed, power: meter, push: 0, keys: true } : null));
  return { bind, aiming, keys };
}
