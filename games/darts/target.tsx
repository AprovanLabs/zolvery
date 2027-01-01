// A target seen face on, where players hold a wavering aim and let go to throw.
import { type PointerEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { type Point, useKeys } from 'zolvery';

const still = () =>
  typeof matchMedia === 'undefined' || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Props of `<TargetBoard>`. */
export interface TargetBoardProps {
  /** Half the width of the picture. The target is centered on (0, 0). */
  size: number;
  /** Takes the whole-number point thrown at. Leave out while this player can't throw. */
  onThrow?: (at: Point) => void;
  /** How far the aim wavers, in target units. Defaults to a tenth of `size`. */
  waver?: number;
  /** Where the keyboard starts aiming. */
  toward?: Point;
  /** What lies at a point, for screen readers. */
  describe?: (at: Point) => string;
  /** Called when the target is pressed while `busy`. */
  onSkip?: () => void;
  busy?: boolean;
  /** SVG of the target. */
  children?: ReactNode;
  label?: string;
}

/** How far the aim wavers over the dartboard. */
export const WAVER = 56;

/** Where an unsteady aim has wandered `t` seconds in, within a circle of radius 1. */
export function wander(t: number, seed: number): Point {
  const a = seed * 2.4;
  return [
    0.62 * Math.sin(t * 4.6 + a) + 0.38 * Math.sin(t * 8.2 + a * 1.7),
    0.62 * Math.sin(t * 3.8 + a * 0.6 + 1) + 0.38 * Math.sin(t * 7.4 + a * 2.3),
  ];
}

/**
 * A target for throwing games. Hold to aim while the mark wavers, drag to
 * move it, and let go to throw. A finger steers the mark from anywhere and a
 * tap moves it. Arrow keys and Enter work too.
 */
export function TargetBoard({
  size,
  onThrow,
  waver = size / 10,
  toward = [0, 0],
  describe,
  onSkip,
  busy,
  children,
  label = 'Target',
}: TargetBoardProps) {
  const svg = useRef<SVGSVGElement>(null);
  const live = !!onThrow && !busy;
  const [center, setCenter] = useState<Point | null>(null);
  const [keyed, setKeyed] = useState(false);
  const [t, setT] = useState(0);
  const held = useRef<{ id: number; x: number; y: number; from: Point; moved: boolean } | null>(
    null,
  );
  const kept = useRef<Point | null>(null);
  const began = useRef(0);
  const fired = useRef(0);
  const [tx, ty] = toward;
  useEffect(() => {
    kept.current = null;
  }, [tx, ty]);
  const clock = useRef({ t: 0, seed: 1 });
  const aiming = live && (center !== null || keyed);
  const at: Point = center ?? toward;

  useEffect(() => {
    if (!live) {
      held.current = null;
      setCenter(null);
    }
  }, [live]);

  useEffect(() => {
    if (!aiming) return;
    const pace = still() ? 0.7 : 1;
    let before = performance.now();
    let id = requestAnimationFrame(function tick(now) {
      clock.current.t += (Math.min(100, Math.max(0, now - before)) / 1000) * pace;
      before = now;
      setT(clock.current.t);
      id = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(id);
  }, [aiming]);

  const fit = (v: number) => Math.max(-size, Math.min(size, v));
  const mark = (c: Point, time: number): Point => {
    const w = wander(time, clock.current.seed);
    return [fit(c[0] + w[0] * waver), fit(c[1] + w[1] * waver)];
  };
  const fire = (c: Point) => {
    const m = mark(c, clock.current.t);
    clock.current.seed += 1;
    fired.current = performance.now();
    held.current = null;
    if (!keyed) setCenter(null);
    onThrow?.([Math.round(m[0]) + 0, Math.round(m[1]) + 0]);
  };

  const scale = () => (2 * size) / (svg.current!.getBoundingClientRect().width || 1);
  const toTarget = (e: { clientX: number; clientY: number }): Point => {
    const r = svg.current!.getBoundingClientRect();
    const k = scale();
    return [fit((e.clientX - r.left) * k - size), fit((e.clientY - r.top) * k - size)];
  };
  const follow = (e: PointerEvent): Point => {
    const h = held.current!;
    const dx = e.clientX - h.x;
    const dy = e.clientY - h.y;
    if (Math.hypot(dx, dy) > 8) h.moved = true;
    const k = scale();
    return [fit(h.from[0] + dx * k), fit(h.from[1] + dy * k)];
  };

  const down = (e: PointerEvent<SVGSVGElement>) => {
    if (busy) {
      // A second press right after throwing is an accident.
      if (performance.now() - fired.current > 600) onSkip?.();
      return;
    }
    if (!live || e.button !== 0 || held.current) return;
    e.preventDefault();
    svg.current?.setPointerCapture?.(e.pointerId);
    // A finger steers the mark from wherever it rests, so it never hides it.
    const touch = e.pointerType !== 'mouse';
    const from = touch ? (kept.current ?? toward) : toTarget(e);
    began.current = e.timeStamp;
    held.current = { id: e.pointerId, x: e.clientX, y: e.clientY, from, moved: !touch };
    clock.current.seed = Math.floor(Math.random() * 100);
    setKeyed(false);
    setCenter(from);
  };
  const move = (e: PointerEvent<SVGSVGElement>) => {
    if (held.current?.id === e.pointerId) setCenter(follow(e));
  };
  const up = (e: PointerEvent<SVGSVGElement>) => {
    const h = held.current;
    if (!h || h.id !== e.pointerId || !live) return;
    const c = follow(e);
    if (!h.moved && e.timeStamp - began.current < 250) {
      // A quick tap moves the mark there.
      kept.current = toTarget(e);
      held.current = null;
      setCenter(null);
      return;
    }
    kept.current = c;
    fire(c);
  };
  const drop = (e: PointerEvent<SVGSVGElement>) => {
    if (held.current?.id !== e.pointerId) return;
    held.current = null;
    setCenter(null);
  };

  useKeys(
    live
      ? (key, e) => {
          const k = size * (e.shiftKey ? 0.01 : 0.05);
          const step: Record<string, Point> = {
            ArrowLeft: [-k, 0],
            ArrowRight: [k, 0],
            ArrowUp: [0, -k],
            ArrowDown: [0, k],
          };
          if (step[key]) {
            setKeyed(true);
            setCenter([fit(at[0] + step[key][0]), fit(at[1] + step[key][1])]);
          } else if (key === 'Enter' || key === ' ') {
            if (keyed) fire(at);
            else {
              setKeyed(true);
              setCenter(at);
            }
          } else return;
          return true;
        }
      : busy && onSkip
        ? (key) => {
            if (key === 'Enter' || key === ' ' || key === 'Escape') {
              onSkip();
              return true;
            }
          }
        : undefined,
  );

  const m = mark(at, t);
  const u = size / 20;
  const ring = `M${-u * 1.5} 0H${-u * 0.5}M${u * 0.5} 0H${u * 1.5}M0 ${-u * 1.5}V${-u * 0.5}M0 ${u * 0.5}V${u * 1.5}`;
  return (
    <div className={'darts-target'}>
      <svg
        ref={svg}
        className="darts-target-face"
        viewBox={`${-size} ${-size} ${2 * size} ${2 * size}`}
        role="application"
        aria-label={label}
        aria-roledescription="target"
        tabIndex={live ? 0 : -1}
        data-live={live || undefined}
        data-busy={busy || undefined}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={drop}
        onLostPointerCapture={drop}
        onContextMenu={(e) => e.preventDefault()}
        onFocus={(e) => {
          if (live && e.currentTarget.matches(':focus-visible')) setKeyed(true);
        }}
      >
        {children}
        {live && !aiming && (
          <g pointerEvents="none" fill="none">
            <circle
              cx={(kept.current ?? toward)[0]}
              cy={(kept.current ?? toward)[1]}
              r={u * 1.1}
              stroke="var(--z-ink)"
              strokeWidth={u * 0.4}
            />
            <circle
              cx={(kept.current ?? toward)[0]}
              cy={(kept.current ?? toward)[1]}
              r={u * 1.1}
              stroke="var(--z-paper)"
              strokeWidth={u * 0.2}
            />
          </g>
        )}
        {aiming && (
          <g pointerEvents="none" fill="none" strokeLinecap="round">
            <circle
              cx={at[0]}
              cy={at[1]}
              r={waver}
              stroke="var(--z-paper)"
              strokeOpacity={0.5}
              strokeWidth={u * 0.12}
              strokeDasharray={`${u * 0.3} ${u * 0.4}`}
            />
            <g className="darts-target-mark" transform={`translate(${m[0]} ${m[1]})`}>
              {(
                [
                  ['var(--z-ink)', 0.5],
                  ['var(--z-hold)', 0.24],
                ] as const
              ).map(([c, w]) => (
                <g key={c} stroke={c} strokeWidth={u * w}>
                  <circle r={u} />
                  <path d={ring} />
                </g>
              ))}
              <circle
                r={u * 0.16}
                fill="var(--z-hold)"
                stroke="var(--z-ink)"
                strokeWidth={u * 0.1}
              />
            </g>
          </g>
        )}
      </svg>
      <p className="z-hidden" aria-live="polite">
        {live && keyed && describe ? `Aiming at ${describe(at)}.` : ''}
      </p>
    </div>
  );
}
