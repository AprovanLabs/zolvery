// A field for throwing straight at a mark, with no meters beside it. The mark
// wanders while held, so the moment of release matters. Only the view uses
// this; the rules get the point released.
import { type PointerEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { type Point, useKeys, useRoom } from 'zolvery';

/** Where an unsteady aim has wandered `t` seconds in, each way within -1 to 1. */
function wander(t: number, seed: number): Point {
  const a = seed * 2.4;
  return [
    0.7 * Math.sin(t * 2.6 + a) + 0.3 * Math.sin(t * 4.3 + a * 1.7),
    0.75 * Math.sin(t * 2.1 + a * 0.6 + 1) + 0.25 * Math.sin(t * 3.9 + a * 2.3),
  ];
}

const pace = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
    ? 0.7
    : 1;

/** Redraws `draw` every frame. */
function Ticking({ draw }: { draw: () => ReactNode }) {
  const [, tick] = useState(0);
  useEffect(() => {
    let id = requestAnimationFrame(function step() {
      tick((n) => n + 1);
      id = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(id);
  }, []);
  return <>{draw()}</>;
}

export interface Aim {
  /** Where the player aims. */
  at: Point;
  /** How far the aim has wandered, each way within -1 to 1. */
  drift: Point;
  /** True while the player is steering. */
  held: boolean;
}

export interface ThrowFieldProps {
  /** Size of the picture. */
  width: number;
  height: number;
  /** Pixels the rest of the page takes around the field. */
  around: number;
  label: string;
  /** Where the aim starts, in the game's own units. */
  from: Point;
  /** Starts the aim over when this changes. */
  round: string | number;
  /** Where a drag up begins. */
  near: Point;
  /** How far the aim moves for each picture unit dragged right and down. */
  gain: Point;
  /** How far an arrow key moves the aim. */
  step: Point;
  /** Keeps an aim within reach. */
  bound: (p: Point) => Point;
  /** The aim under a tapped place in the picture, or null. */
  pick?: (p: Point) => Point | null;
  /** Takes a throw. Leave out while this player can't throw. */
  onThrow?: (aim: Aim) => void;
  /** Called when the field is pressed while a throw shows. */
  onSkip?: () => void;
  /** What lies at an aim, for screen readers. */
  describe?: (p: Point) => string;
  guide: (aim: Aim) => ReactNode;
  /** SVG beneath and over the guide. */
  children: ReactNode;
  over?: ReactNode;
  /** Controls laid over a corner of the field. */
  tools?: ReactNode;
}

/** Pixels a press travels before it counts as a drag. */
const SLACK = 12;

/**
 * Drag up anywhere on the field to push the mark out and let go to throw.
 * Dragging back down cancels. A tap moves the mark. Arrows steer and Space
 * or Enter throws.
 */
export function ThrowField({
  width,
  height,
  around,
  label,
  from,
  round,
  near,
  gain,
  step,
  bound,
  pick,
  onThrow,
  onSkip,
  describe,
  guide,
  children,
  over,
  tools,
}: ThrowFieldProps) {
  const room = useRoom();
  const svg = useRef<SVGSVGElement>(null);
  const corner = useRef<HTMLDivElement>(null);
  const live = !!onThrow;
  const [kept, setKept] = useState<{ round: string | number; at: Point; out: boolean }>({
    round,
    at: from,
    out: true,
  });
  const [dragging, setDragging] = useState(false);
  const [keyed, setKeyed] = useState(false);
  const press = useRef<{ id: number; x: number; y: number; was: Point; moved: boolean } | null>(
    null,
  );
  const fired = useRef(0);
  const began = useRef(performance.now());
  const seed = useRef(1);
  const now = kept.round === round ? kept : { round, at: from, out: true };
  const latest = useRef(now);
  latest.current = now;
  const edit = (at: Point, out = true) => {
    latest.current = { round, at: bound(at), out };
    setKept(latest.current);
  };

  useEffect(() => {
    const el = corner.current;
    if (!el) return;
    // Hand the keys back to the field after a choice, so Space throws next.
    const back = (e: Event) => {
      if ((e.target as Element).closest('button')) svg.current?.focus({ preventScroll: true });
    };
    el.addEventListener('click', back);
    return () => el.removeEventListener('click', back);
  }, []);

  useEffect(() => {
    if (live) return;
    press.current = null;
    setDragging(false);
  }, [live]);

  const drift = () => wander(((performance.now() - began.current) / 1000) * pace(), seed.current);
  const fire = () => {
    const aim = { at: bound(latest.current.at), drift: drift(), held: true };
    seed.current++;
    fired.current = performance.now();
    press.current = null;
    setDragging(false);
    onThrow?.(aim);
  };

  const scale = () => width / (svg.current?.getBoundingClientRect().width || width);
  const follow = (e: PointerEvent) => {
    const p = press.current!;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    if (!p.moved) {
      if (Math.hypot(dx, dy) < SLACK) return;
      p.moved = true;
      setDragging(true);
    }
    const k = scale();
    edit([near[0] + dx * k * gain[0], near[1] + (dy + SLACK) * k * gain[1]], dy < -SLACK);
  };
  const down = (e: PointerEvent<SVGSVGElement>) => {
    if (onSkip) {
      // A second press right after throwing is an accident.
      if (performance.now() - fired.current > 400) onSkip();
      return;
    }
    if (!live || e.button !== 0 || press.current) return;
    e.preventDefault();
    svg.current?.focus({ preventScroll: true });
    setKeyed(false);
    svg.current?.setPointerCapture?.(e.pointerId);
    press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, was: now.at, moved: false };
  };
  const up = (e: PointerEvent<SVGSVGElement>, ok: boolean) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    if (ok) follow(e);
    press.current = null;
    setDragging(false);
    if (!live) return;
    if (!p.moved) {
      if (!ok || !pick) return;
      const r = svg.current!.getBoundingClientRect();
      const k = scale();
      const at = pick([(e.clientX - r.left) * k, (e.clientY - r.top) * k]);
      if (at) edit(at);
    } else if (ok && latest.current.out) fire();
    else edit(p.was);
  };

  useKeys(
    live
      ? (key, e) => {
          const k = e.shiftKey ? 0.3 : 1;
          const [x, y] = bound(latest.current.at);
          if (key === 'ArrowLeft') edit([x - step[0] * k, y]);
          else if (key === 'ArrowRight') edit([x + step[0] * k, y]);
          else if (key === 'ArrowUp') edit([x, y - step[1] * k]);
          else if (key === 'ArrowDown') edit([x, y + step[1] * k]);
          else if (key === 'Enter' || key === ' ') fire();
          else return;
          setKeyed(true);
          return true;
        }
      : onSkip
        ? (key) => {
            if (key === 'Enter' || key === ' ' || key === 'Escape') {
              onSkip();
              return true;
            }
          }
        : undefined,
  );

  const held = (dragging && now.out) || keyed;
  const at = bound(dragging && !now.out ? (press.current?.was ?? now.at) : now.at);
  return (
    <div
      className="corn-field"
      style={{
        width: `min(100%, ${Math.round((Math.max(300, room.height - around) * width) / height)}px)`,
      }}
    >
      <svg
        ref={svg}
        className="corn-lane"
        viewBox={`0 0 ${width} ${height}`}
        role="application"
        aria-label={label}
        aria-roledescription="throwing field"
        tabIndex={live ? 0 : -1}
        data-live={live || undefined}
        data-rolling={onSkip ? true : undefined}
        onPointerDown={down}
        onPointerMove={(e) => press.current?.id === e.pointerId && follow(e)}
        onPointerUp={(e) => up(e, true)}
        onPointerCancel={(e) => up(e, false)}
        onLostPointerCapture={(e) => up(e, false)}
        onContextMenu={(e) => e.preventDefault()}
        onFocus={(e) => {
          if (e.currentTarget.matches(':focus-visible')) setKeyed(true);
        }}
      >
        {children}
        {live && <Ticking draw={() => guide({ at, drift: drift(), held })} />}
        <g pointerEvents="none">{over}</g>
      </svg>
      {tools && (
        <div className="corn-tools" ref={corner}>
          {tools}
        </div>
      )}
      <p className="z-hidden" aria-live="polite">
        {live && keyed && describe ? describe(at) : ''}
      </p>
    </div>
  );
}
