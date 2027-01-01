// A target seen face on, where players hold a wavering aim and let go to throw.
import { type PointerEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { Drifting, type DriftWave, type Point, useDrift, useThrow } from 'zolvery';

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
/** The path the aim wavers along. */
export const WAVES: [DriftWave, DriftWave] = [
  [0.62, 4.6, 0.38, 8.2],
  [0.62, 3.8, 0.38, 7.4],
];

type Grip = { x: number; y: number; from: Point; moved: boolean; began: number };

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
  const kept = useRef<Point | null>(null);
  const [tx, ty] = toward;
  useEffect(() => {
    kept.current = null;
  }, [tx, ty]);
  const at: Point = center ?? toward;

  const fit = (v: number) => Math.max(-size, Math.min(size, v));
  const mark = (c: Point, w: Point): Point => [fit(c[0] + w[0] * waver), fit(c[1] + w[1] * waver)];
  const fire = (c: Point) => {
    const m = mark(c, drift.now());
    drift.next();
    hand.fired();
    if (!hand.keyed) setCenter(null);
    onThrow?.([Math.round(m[0]) + 0, Math.round(m[1]) + 0]);
  };

  const scale = () => (2 * size) / (svg.current!.getBoundingClientRect().width || 1);
  const toTarget = (e: { clientX: number; clientY: number }): Point => {
    const r = svg.current!.getBoundingClientRect();
    const k = scale();
    return [fit((e.clientX - r.left) * k - size), fit((e.clientY - r.top) * k - size)];
  };
  const follow = (h: Grip, e: PointerEvent): Point => {
    const dx = e.clientX - h.x;
    const dy = e.clientY - h.y;
    if (Math.hypot(dx, dy) > 8) h.moved = true;
    const k = scale();
    return [fit(h.from[0] + dx * k), fit(h.from[1] + dy * k)];
  };

  const hand = useThrow<Grip>({
    live,
    onSkip: busy ? onSkip : undefined,
    guard: 600,
    showOnFocus: true,
    onPress(e) {
      // A finger steers the mark from wherever it rests, so it never hides it.
      const touch = e.pointerType !== 'mouse';
      const from = touch ? (kept.current ?? toward) : toTarget(e);
      drift.next(Math.floor(Math.random() * 100));
      setCenter(from);
      return { x: e.clientX, y: e.clientY, from, moved: !touch, began: e.timeStamp };
    },
    onMove: (h, e) => setCenter(follow(h, e)),
    onRelease(h, e, cancelled) {
      if (cancelled) return setCenter(null);
      const c = follow(h, e);
      if (!h.moved && e.timeStamp - h.began < 250) {
        // A quick tap moves the mark there.
        kept.current = toTarget(e);
        setCenter(null);
        return;
      }
      kept.current = c;
      fire(c);
    },
    onDrop: () => setCenter(null),
    onKey(key, e) {
      const k = size * (e.shiftKey ? 0.01 : 0.05);
      const step: Record<string, Point> = {
        ArrowLeft: [-k, 0],
        ArrowRight: [k, 0],
        ArrowUp: [0, -k],
        ArrowDown: [0, k],
      };
      if (step[key]) setCenter([fit(at[0] + step[key][0]), fit(at[1] + step[key][1])]);
      else if (key === 'Enter' || key === ' ') {
        if (hand.keyed) fire(at);
        else setCenter(at);
      } else return;
      return true;
    },
  });
  const keyed = hand.keyed;
  const aiming = live && (center !== null || keyed);
  const drift = useDrift({ waves: WAVES });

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
        data-live={live || undefined}
        data-busy={busy || undefined}
        {...hand.bind}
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
            <Drifting drift={drift}>
              {(w) => (
                <g className="darts-target-mark" transform={`translate(${mark(at, w).join(' ')})`}>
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
              )}
            </Drifting>
          </g>
        )}
      </svg>
      <p className="z-hidden" aria-live="polite">
        {live && keyed && describe ? `Aiming at ${describe(at)}.` : ''}
      </p>
    </div>
  );
}
