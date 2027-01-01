// A table seen from above, where players aim and shoot.
import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { Seat } from '../api';
import {
  type Arena,
  type ArenaOptions,
  type Contact,
  arena as makeArena,
  type Point,
  type Roll,
  type Shot,
  toShot,
} from '../play/physics';
import { cx, seatColor, vars } from './base';
import { useKeys } from './keys';
import { still } from './motion';
import { spotsAt } from './replay';
import { COLUMN, useStance, WIDE_COLUMN } from './stance';

/** How one body looks. */
export interface Ball {
  /** Fill color. Defaults to white, or the seat's color. */
  color?: string;
  seat?: Seat;
  /** A number or short mark on the body. */
  label?: string | number;
  /** A colored band across a white body. */
  stripe?: boolean;
  /** A small mark that tells seats apart. A seated body without a label gets one. */
  mark?: 'dot' | 'ring' | 'bar' | 'diamond';
  /** What a screen reader calls it. */
  name?: string;
  /** Draws a flat disc with a rim. */
  puck?: boolean;
  /** Rings the body as one to aim for. */
  target?: boolean;
  /** SVG drawn in place of the usual ball, centered on the origin. */
  art?: ReactNode;
}

/** Props of `<ShotTable>`. */
export interface ShotTableProps {
  /** A table, or the options to make one from when only the view needs it. */
  arena: Arena | ArenaOptions;
  /** Where bodies rest. */
  spots: readonly (Point | null)[];
  /** The body to shoot. */
  body?: number;
  ball?: (i: number) => Ball;
  /** Takes a shot. Leave out while this player can't shoot. */
  onShoot?: (shot: Shot, from: Point) => void;
  /**
   * `cue`: drag to turn the aim and pull the power bar. `flick`: the same
   * without a cue, and a press anywhere `place` accepts moves the body there.
   * `pull`: drag back anywhere on the table and let go. `push`: drag forward
   * anywhere and let go, and drag sideways near the body to place it.
   * Defaults to `cue`.
   */
  gesture?: 'cue' | 'flick' | 'pull' | 'push';
  /** Degrees the aim may turn to either side of `toward`. */
  arc?: number;
  /** The span of power, from 0 to 1, that the controls cover. Narrow it for finer control. */
  range?: [number, number];
  /** Direction to start aiming in. */
  toward?: Point;
  /** Power the keyboard starts with, from 0 to 1. Defaults to 0.5. */
  power?: number;
  /** Starts the aim over when this changes. */
  round?: string | number;
  /** Lets the player move the body first. Returns where it may go, or null. */
  place?: (p: Point) => Point | null;
  /** Offers follow and draw. */
  spin?: boolean;
  /**
   * `hit` shows where bodies go after contact, `path` the way ahead, `line` a
   * straight stretch, `half` the first half of the way this power carries,
   * leaving the rest to the player's judgment, `none` only a stub.
   */
  guide?: 'hit' | 'path' | 'line' | 'half' | 'none';
  /**
   * Leaves aiming to the player's hand. A tap aims exactly where pressed,
   * without snapping to a body or hole, and moving the body carries the aim
   * along without holding on to a target.
   */
  freehand?: boolean;
  /** How far the guide reaches, in table units. With `half`, how far a faint line carries on. */
  sight?: number;
  /**
   * Draws the aim in place of the guide and the pull band, such as the arc of
   * a thrown ball. `held` is true while the player is setting the power.
   * `power` runs from 0 to 1 across `range`.
   */
  preview?: (shot: Shot, aim: { from: Point; power: number; held: boolean }) => ReactNode;
  /** Hears a tap on the table. Return true to keep the aim as it was. */
  onTap?: (at: Point) => boolean | void;
  /** Whether hitting this body first is a foul, which the guide marks. */
  foul?: (i: number) => boolean;
  /** A recorded roll to draw in place of `spots`. */
  roll?: Roll | null;
  /** Seconds into `roll`. */
  t?: number;
  /** The shot behind `roll`, drawn while `t` is negative. */
  coming?: { body: number; shot: Shot } | null;
  /** Called when the table is pressed during a roll. */
  onSkip?: () => void;
  /** Space drawn around the table, in table units. */
  margin?: number;
  /**
   * Turns the table a quarter so its left side is at the bottom: `auto` stands
   * a wide table upright on portrait screens. A number turns it that many
   * quarters counterclockwise, so `turn={1}` brings the left side to the bottom.
   */
  turn?: 'auto' | boolean | number;
  /** Tallest the table is drawn, in pixels. By default it fills the height the screen has. */
  tall?: number;
  /** SVG drawn beneath the bodies, in table units. */
  children?: ReactNode;
  /** SVG drawn over the bodies. */
  over?: ReactNode;
  /** SVG that stays upright at a point when the table turns, such as a flag or a number. `under` puts it beneath the bodies. */
  pins?: { at: Point; art: ReactNode; under?: boolean }[];
  /** Bodies drawn faintly beneath the others, which take no part in the shot. */
  ghosts?: { at: Point; ball: Ball }[];
  /** Extra controls beside the fine adjustment. */
  tools?: ReactNode;
  label?: string;
  /** Verb on the shoot button. */
  verb?: string;
  className?: string;
}

const TAU = Math.PI * 2;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const wrap = (a: number) => ((((a + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
const unit = (a: number): Point => [Math.cos(a), Math.sin(a)];

/** Maps table units to the drawn picture and back. A number counts quarter turns counterclockwise. */
export function framing(w: number, h: number, turned: boolean | number) {
  const n = typeof turned === 'number' ? ((turned % 4) + 4) % 4 : turned ? 1 : 0;
  if (n === 2)
    return {
      w,
      h,
      transform: `matrix(-1 0 0 -1 ${w} ${h})`,
      toView: (p: Point): Point => [w - p[0], h - p[1]],
      toTable: (p: Point): Point => [w - p[0], h - p[1]],
      dirToTable: (p: Point): Point => [-p[0] + 0, -p[1] + 0],
      dirToView: (p: Point): Point => [-p[0] + 0, -p[1] + 0],
    };
  if (n === 3)
    return {
      w: h,
      h: w,
      transform: `matrix(0 1 -1 0 ${h} 0)`,
      toView: (p: Point): Point => [h - p[1], p[0]],
      toTable: (p: Point): Point => [p[1], h - p[0]],
      dirToTable: (p: Point): Point => [p[1], -p[0] + 0],
      dirToView: (p: Point): Point => [-p[1] + 0, p[0]],
    };
  return n === 1
    ? {
        w: h,
        h: w,
        transform: `matrix(0 -1 1 0 0 ${w})`,
        toView: (p: Point): Point => [p[1], w - p[0]],
        toTable: (p: Point): Point => [w - p[1], p[0]],
        dirToTable: (p: Point): Point => [-p[1], p[0]],
        dirToView: (p: Point): Point => [p[1], -p[0]],
      }
    : {
        w,
        h,
        transform: undefined,
        toView: (p: Point) => p,
        toTable: (p: Point) => p,
        dirToTable: (p: Point) => p,
        dirToView: (p: Point) => p,
      };
}

/** How a picture `vw` by `vh` sits centered in a box on screen. */
export function lens(
  r: { left: number; top: number; width: number; height: number },
  vw: number,
  vh: number,
) {
  const k = Math.min(r.width / vw, r.height / vh) || 1;
  const x = r.left + (r.width - vw * k) / 2;
  const y = r.top + (r.height - vh * k) / 2;
  return { k, at: (cx: number, cy: number): Point => [(cx - x) / k, (cy - y) / k] };
}

/**
 * How far a finger moving from `a` to `b` turns an aim around `o`. Near the
 * body the turn is damped, so small slips don't swing the aim.
 */
export function turnBy(o: Point, a: Point, b: Point, least: number): number {
  const ax = a[0] - o[0];
  const ay = a[1] - o[1];
  const d = Math.hypot(ax, ay);
  if (d < 1e-6) return 0;
  const across = (ax * (b[1] - a[1]) - ay * (b[0] - a[0])) / d;
  return across / Math.max(d, least);
}

/** Where the struck body and the striking one head after contact. */
export function split(dir: Point, c: Contact): { struck: Point; after: Point; share: number } {
  const s: Point = [-c.normal[0], -c.normal[1]];
  const share = dir[0] * s[0] + dir[1] * s[1];
  const ax = dir[0] - s[0] * share;
  const ay = dir[1] - s[1] * share;
  const l = Math.hypot(ax, ay) || 1;
  return { struck: s, after: [ax / l, ay / l], share };
}

const along = (p: Point, d: Point, k: number): Point => [p[0] + d[0] * k, p[1] + d[1] * k];

function Line({ a, b, ...rest }: { a: Point; b: Point; [k: string]: unknown }) {
  return <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} {...rest} />;
}

const MARKS = ['dot', 'ring', 'bar', 'diamond'] as const;

/** One ball or puck, centered on the origin. */
function BallFace({ ball, r }: { ball: Ball; r: number }) {
  if (ball.art)
    return (
      <g className="z-ball" data-probe-seat={ball.seat}>
        {ball.art}
      </g>
    );
  const mark =
    ball.mark ??
    (ball.seat !== undefined && ball.label === undefined ? MARKS[ball.seat % 4] : undefined);
  const fill = ball.color ?? (ball.seat !== undefined ? seatColor(ball.seat) : 'var(--z-paper)');
  const line = r * 0.16;
  const text = ball.label === undefined ? '' : String(ball.label);
  return (
    <g className="z-ball" data-probe-seat={ball.seat} data-shape={mark}>
      <circle r={r} fill={ball.stripe ? 'var(--z-paper)' : fill} />
      {ball.puck && (
        <circle
          r={r * 0.68}
          fill="none"
          stroke="var(--z-ink)"
          strokeOpacity={0.35}
          strokeWidth={line * 0.8}
        />
      )}
      {ball.stripe && (
        <path
          d={`M${-r * 0.8} ${-r * 0.6}H${r * 0.8}A${r} ${r} 0 0 1 ${r * 0.8} ${r * 0.6}H${-r * 0.8}A${r} ${r} 0 0 1 ${-r * 0.8} ${-r * 0.6}Z`}
          fill={fill}
        />
      )}
      {text && (
        <>
          <circle r={r * 0.6} fill="var(--z-paper)" />
          <text
            className="z-ball-text"
            y={r * 0.04}
            fontSize={r * (text.length > 1 ? 0.74 : 0.9)}
            textAnchor="middle"
            dominantBaseline="central"
          >
            {text}
          </text>
        </>
      )}
      {mark === 'dot' && <circle r={r * 0.3} fill="var(--z-ink)" />}
      {mark === 'ring' && (
        <circle r={r * 0.5} fill="none" stroke="var(--z-ink)" strokeWidth={line} />
      )}
      {mark === 'bar' && (
        <path
          d={`M${-r * 0.45} 0H${r * 0.45}`}
          stroke="var(--z-ink)"
          strokeWidth={line * 1.4}
          strokeLinecap="round"
        />
      )}
      {mark === 'diamond' && (
        <path
          d={`M0 ${-r * 0.45}L${r * 0.45} 0L0 ${r * 0.45}L${-r * 0.45} 0Z`}
          fill="var(--z-ink)"
        />
      )}
      <circle r={r - line / 2} fill="none" stroke="var(--z-ink)" strokeWidth={line} />
    </g>
  );
}

/** A ball or puck on its own, such as beside a score. `gone` fades it. */
export function BallIcon({ size = 20, gone, ...ball }: Ball & { size?: number; gone?: boolean }) {
  return (
    <svg
      className="z-ball-icon"
      viewBox="-10 -10 20 20"
      width={size}
      height={size}
      role={ball.name ? 'img' : undefined}
      aria-label={ball.name}
      aria-hidden={ball.name ? undefined : true}
      data-gone={gone || undefined}
    >
      <BallFace ball={ball} r={10} />
    </svg>
  );
}

type Drag =
  | { kind: 'turn'; id: number; start: Point; last: Point; moved: boolean; touch: boolean }
  | {
      kind: 'pull';
      id: number;
      start: Point;
      moved: boolean;
      was: number;
      wasPower: number;
      /** Where the press began, when moving sideways may place the body. */
      grip?: Point;
    }
  | { kind: 'place'; id: number; grab: Point };

interface Draft {
  round: string | number;
  angle: number;
  power: number;
  spin: number;
  at: Point | null;
  /** The point aimed at, kept while the body is moved. */
  mark: Point | null;
}

const LEAST_PULL = 0.04;
/** Pixels a pull travels before it counts. */
const SLACK = 16;

/**
 * A table for `arena` games. Players aim by touch, mouse, or keyboard, and
 * `roll` with `t` from `useReplay` plays a shot back.
 */
export function ShotTable({
  arena: ground,
  spots,
  body = 0,
  ball,
  onShoot,
  gesture = 'cue',
  arc,
  range,
  toward,
  power: opening0 = 0.5,
  round = 0,
  place,
  spin: spins,
  guide = 'hit',
  freehand,
  sight,
  preview,
  onTap,
  foul,
  roll,
  t = 0,
  coming,
  onSkip,
  margin,
  turn = 'auto',
  tall,
  children,
  over,
  pins,
  ghosts,
  tools,
  label = 'Table',
  verb = 'Shoot',
  className,
}: ShotTableProps) {
  const arena = useMemo(() => ('cast' in ground ? ground : makeArena(ground)), [ground]);
  const R = arena.radius;
  const long = Math.max(arena.width, arena.height);
  const m = margin ?? R * 2;
  const box = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const column = tools ? WIDE_COLUMN : COLUMN;
  const quarters = typeof turn === 'number' ? ((turn % 4) + 4) % 4 : 0;
  const lie = typeof turn === 'number' ? quarters % 2 === 1 : turn;
  const stance = useStance(box, {
    w: arena.width,
    h: arena.height,
    margin: m,
    turn: lie,
    tall,
    column,
  });
  const turned = stance?.turned ?? lie === true;
  const beside = !!stance?.beside;
  const f = framing(arena.width, arena.height, typeof turn === 'number' ? quarters : turned);
  const vw = f.w + 2 * m;
  const vh = f.h + 2 * m;

  const home = spots[body] ?? null;
  const facing: Point =
    toward ?? (home ? [arena.width / 2 - home[0], arena.height / 2 - home[1]] : [1, 0]);
  const axis = Math.atan2(facing[1], facing[0]);
  const pushes = gesture === 'push';
  const flicks = gesture === 'flick';
  const limit = (a: number) => {
    if (arc === undefined) return a;
    const most = (arc * Math.PI) / 180;
    return axis + clamp(wrap(a - axis), -most, most);
  };
  // Controls run from 0 to 1 across `range`.
  const [lo, hi] = range ?? [0, 1];
  const real = (p: number) => lo + (hi - lo) * p;
  /** The point an aim holds on to while the body moves. */
  const markOf = (list: readonly (Point | null)[], u: Point): Point => {
    const o = list[body];
    if (freehand && o) {
      const l = Math.hypot(u[0], u[1]) || 1;
      const d = Math.hypot(arena.width / 2 - o[0], arena.height / 2 - o[1]);
      return [o[0] + (u[0] / l) * d, o[1] + (u[1] / l) * d];
    }
    const c = arena.cast(list, body, u[0], u[1]);
    if (!flicks) return c.at;
    if (c.body >= 0) return list[c.body]!;
    return c.hole >= 0 ? arena.options.holes![c.hole].at : c.at;
  };
  const opening = (): Draft => ({
    round,
    angle: axis,
    power: clamp((opening0 - lo) / (hi - lo), 0, 1),
    spin: 0,
    at: null,
    mark: place && home && !pushes ? markOf(spots, facing) : null,
  });
  const [kept, setKept] = useState<Draft>(opening);
  const draft = kept.round === round ? kept : opening();
  if (draft !== kept) setKept(draft);
  const latest = useRef(draft);
  latest.current = draft;
  const edit = (change: Partial<Draft>) => {
    latest.current = { ...latest.current, ...change };
    if (change.angle !== undefined) latest.current.angle = limit(change.angle);
    setKept(latest.current);
  };

  const [pull, setPull] = useState<number | null>(null);
  const [keyed, setKeyed] = useState(false);
  const drag = useRef<Drag | null>(null);
  const live = !!onShoot && !!home && !roll;
  useEffect(() => {
    if (!live) {
      drag.current = null;
      setPull(null);
    }
  }, [live]);
  useEffect(() => {
    drag.current = null;
    setPull(null);
  }, [turned, beside]);

  // A placed body stays put while its shot is on the way.
  const placed = home && (place || !live) ? draft.at : null;
  const from: Point = placed || home || [0, 0];
  const dir = unit(draft.angle);
  const power = pull ?? draft.power;
  const now = placed ? spots.map((p, i) => (i === body ? placed : p)) : spots;

  const fired = useRef(0);
  const fire = (p: number) => {
    fired.current = performance.now();
    const d = latest.current;
    const u = unit(d.angle);
    setPull(null);
    drag.current = null;
    if (onShoot) onShoot(toShot(u[0], u[1], real(p), d.spin), (place && d.at) || home || [0, 0]);
  };

  // Screen pixels to table units.
  const view = () => lens(svg.current!.getBoundingClientRect(), vw, vh);
  const scale = () => (svg.current ? view().k : 1);
  const toTable = (e: { clientX: number; clientY: number }): Point => {
    const p = view().at(e.clientX, e.clientY);
    return f.toTable([p[0] - m, p[1] - m]);
  };

  const aimAt = (p: Point) => {
    // A press near a body aims at its center.
    let best = p;
    let near = Math.max(R * 1.6, 22 / scale());
    if (!freehand)
      spots.forEach((q, i) => {
        if (!q || i === body) return;
        const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (d < near) {
          near = d;
          best = q;
        }
      });
    for (const h of freehand ? [] : (arena.options.holes ?? [])) {
      const d = Math.hypot(h.at[0] - p[0], h.at[1] - p[1]);
      if (d < Math.max(near, h.r)) {
        near = d;
        best = h.at;
      }
    }
    if (Math.hypot(best[0] - from[0], best[1] - from[1]) > R * 0.5)
      edit({ angle: Math.atan2(best[1] - from[1], best[0] - from[0]), mark: best });
  };
  const put = (q: Point) => {
    const k = latest.current.mark;
    if (k && Math.hypot(k[0] - q[0], k[1] - q[1]) > R * 2)
      edit({ at: q, angle: Math.atan2(k[1] - q[1], k[0] - q[0]) });
    else edit({ at: q });
  };

  const pullLength = () => {
    const r = svg.current?.getBoundingClientRect();
    const side = Math.max(r?.width ?? 300, r?.height ?? 300);
    return pushes ? clamp(side * 0.42, 170, 300) : clamp(side * 0.32, 130, 220);
  };
  /** How far a press has dragged in the direction that counts. */
  const reachOf = (e: { clientX: number; clientY: number }, start: Point) => {
    const dx = e.clientX - start[0];
    const dy = e.clientY - start[1];
    if (!pushes) return Math.hypot(dx, dy);
    const v = f.dirToTable([dx, dy]);
    const u = unit(axis);
    return v[0] * u[0] + v[1] * u[1] > 0 ? Math.hypot(dx, dy) : 0;
  };
  /** Whether `p` lies in the band across the table where the body starts. */
  const inBand = (p: Point) => {
    const u = unit(axis);
    return (
      Math.abs((p[0] - from[0]) * u[0] + (p[1] - from[1]) * u[1]) < Math.max(R * 2, 30 / scale())
    );
  };

  /** Short pulls are coarse, so one aimed close to a nearby hole settles on it. */
  const steady = (angle: number, far: number) => {
    for (const h of arena.options.holes ?? []) {
      const d = Math.hypot(h.at[0] - from[0], h.at[1] - from[1]);
      if (d < 1 || d > long * 0.3) continue;
      const to = Math.atan2(h.at[1] - from[1], h.at[0] - from[0]);
      const slack = Math.min(0.12, Math.max(Math.atan(h.r / d) * 0.6, 4 / far));
      if (Math.abs(wrap(to - angle)) < slack && arena.clear(now, from, h.at, [body])) return to;
    }
    return angle;
  };

  const down = (e: PointerEvent<SVGSVGElement>) => {
    if (roll) {
      // A second press right after shooting is an accident.
      if (performance.now() - fired.current > 400) onSkip?.();
      return;
    }
    if (!live || e.button !== 0 || drag.current) return;
    e.preventDefault();
    setKeyed(false);
    svg.current?.setPointerCapture?.(e.pointerId);
    const p = toTable(e);
    const at: Point = [e.clientX, e.clientY];
    const grip = Math.max(R * 1.8, 26 / scale());
    const spot = place && flicks ? place(p) : null;
    const gap = (q: Point) => Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (place && !pushes && Math.hypot(p[0] - from[0], p[1] - from[1]) < grip) {
      drag.current = { kind: 'place', id: e.pointerId, grab: [from[0] - p[0], from[1] - p[1]] };
    } else if (
      spot &&
      gap(spot) < grip &&
      !spots.some((q, i) => q && i !== body && gap(q) < gap(spot))
    ) {
      put(spot);
      drag.current = { kind: 'place', id: e.pointerId, grab: [spot[0] - p[0], spot[1] - p[1]] };
    } else if (gesture === 'pull' || pushes) {
      drag.current = {
        grip: place && inBand(p) ? p : undefined,
        kind: 'pull',
        id: e.pointerId,
        start: at,
        moved: false,
        was: draft.angle,
        wasPower: draft.power,
      };
    } else {
      drag.current = {
        kind: 'turn',
        id: e.pointerId,
        start: at,
        last: p,
        moved: false,
        touch: e.pointerType !== 'mouse',
      };
    }
  };

  const move = (e: PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (d.kind === 'place') {
      const p = toTable(e);
      const q = place?.([p[0] + d.grab[0], p[1] + d.grab[1]]);
      if (q) put(q);
      return;
    }
    const dx = e.clientX - d.start[0];
    const dy = e.clientY - d.start[1];
    const far = Math.hypot(dx, dy);
    if (!d.moved && far < 6) return;
    d.moved = true;
    if (d.kind === 'pull' && pushes) {
      const v = f.dirToTable([dx, dy]);
      const u = unit(axis);
      if (d.grip) {
        const ahead = v[0] * u[0] + v[1] * u[1];
        const across = Math.abs(v[0] * u[1] - v[1] * u[0]);
        if (across > ahead) {
          const grab: Point = [from[0] - d.grip[0], from[1] - d.grip[1]];
          drag.current = { kind: 'place', id: d.id, grab };
          const p = toTable(e);
          const q = place?.([p[0] + grab[0], p[1] + grab[1]]);
          if (q) put(q);
          return;
        }
        d.grip = undefined;
      }
      const gone = reachOf(e, d.start);
      if (gone > SLACK) edit({ angle: Math.atan2(v[1], v[0]) });
      setPull(clamp((gone - SLACK) / pullLength(), 0, 1));
      return;
    }
    if (d.kind === 'pull') {
      const v = f.dirToTable([-dx, -dy]);
      if (far > SLACK) edit({ angle: steady(Math.atan2(v[1], v[0]), far) });
      setPull(clamp((far - SLACK) / pullLength(), 0, 1));
      return;
    }
    const p = toTable(e);
    if (d.touch) {
      nudge(turnBy(from, d.last, p, long * 0.18));
    } else if (Math.hypot(p[0] - from[0], p[1] - from[1]) > R) {
      edit({ angle: Math.atan2(p[1] - from[1], p[0] - from[0]), mark: p });
    }
    d.last = p;
  };

  const up = (e: PointerEvent<SVGSVGElement>, cancelled = false) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (d.kind === 'place') return;
    if (!d.moved) {
      if (cancelled) return;
      if (onTap?.(toTable(e))) return;
      if (d.kind === 'pull' && d.grip) {
        const q = place?.(d.grip);
        if (q) put(q);
      } else aimAt(toTable(e));
      return;
    }
    if (d.kind === 'pull') {
      const far = reachOf(e, d.start);
      const p = clamp((far - SLACK) / pullLength(), 0, 1);
      if (cancelled || p < LEAST_PULL) {
        edit({ angle: d.was, power: d.wasPower });
        setPull(null);
      } else {
        edit({ power: p });
        fire(p);
      }
    }
  };

  /** Aims at the next body around, for keyboard players. */
  const nextTarget = (by: number) => {
    const list = spots
      .map((q, i) => ({ q, i }))
      .filter((o) => o.q && o.i !== body && !foul?.(o.i))
      .map(
        (o) => wrap(Math.atan2(o.q![1] - from[1], o.q![0] - from[0]) - latest.current.angle) * by,
      )
      .map((a) => (a < 0.001 ? a + TAU : a));
    if (!list.length) return false;
    nudge(Math.min(...list) * by);
    return true;
  };
  const nudge = (by: number) => {
    const angle = limit(latest.current.angle + by);
    const u = unit(angle);
    edit({ angle, mark: place && !pushes ? markOf(now, u) : null });
  };
  const strengthen = (by: number) => {
    setKeyed(true);
    edit({ power: clamp(Math.round((latest.current.power + by) * 100) / 100, 0.01, 1) });
  };

  useKeys(
    live
      ? (key, e) => {
          const el = e.target as HTMLElement | null;
          if (el?.closest?.('[role="slider"]')) return;
          const fine = e.shiftKey ? 0.002 : 0.02;
          if (key === 'ArrowLeft') nudge(-fine);
          else if (key === 'ArrowRight') nudge(fine);
          else if (key === 'ArrowUp') strengthen(e.shiftKey ? 0.01 : 0.05);
          else if (key === 'ArrowDown') strengthen(e.shiftKey ? -0.01 : -0.05);
          else if (key === 'Enter' || key === ' ') fire(latest.current.power);
          else if (key === 'n' || key === 'N' || key === 'p' || key === 'P') {
            if (!nextTarget(/^n$/i.test(key) ? 1 : -1)) return;
          } else if (place && /^[wasd]$/i.test(key)) {
            const k = R * (e.shiftKey ? 0.25 : 1);
            const v: Record<string, Point> = { w: [0, -k], s: [0, k], a: [-k, 0], d: [k, 0] };
            const s = f.dirToTable(v[key.toLowerCase()]);
            const q = place([from[0] + s[0], from[1] + s[1]]);
            if (q) put(q);
          } else return;
          setKeyed(true);
          return true;
        }
      : roll && onSkip
        ? (key) => {
            if (key === 'Enter' || key === ' ' || key === 'Escape') {
              onSkip();
              return true;
            }
          }
        : undefined,
  );

  const shown = roll ? spotsAt(roll, t) : now;
  const look = (i: number): Ball => ball?.(i) ?? {};
  const reachGuide = sight ?? long * 0.22;
  const px = stance ? stance.width / vw : 1;
  const stroke = Math.max(R * 0.16, 1.6 / px);

  let aimLayer: ReactNode = null;
  let cueLayer: ReactNode = null;
  const cue = (o: Point, d: Point, back: number) => {
    const a = along(o, d, -(R * 1.5 + back * R * 7));
    const b = along(a, d, -long * 0.55);
    const tip = along(a, d, -R * 0.5);
    return (
      <g className="z-cue">
        <Line a={a} b={b} stroke="var(--z-ink)" strokeWidth={R * 0.95} strokeLinecap="round" />
        <Line a={a} b={b} stroke="var(--z-wood)" strokeWidth={R * 0.6} strokeLinecap="round" />
        <Line
          a={along(a, d, -long * 0.36)}
          b={b}
          stroke="var(--z-ink)"
          strokeWidth={R * 0.95}
          strokeLinecap="round"
        />
        <Line a={a} b={tip} stroke="var(--z-deep)" strokeWidth={R * 0.6} strokeLinecap="round" />
      </g>
    );
  };
  const arrow = (o: Point, d: Point, p: number) => {
    const U = Math.min(R, long * 0.018);
    const len = U * 3 + p * long * 0.22;
    const a = along(o, d, R + U * 0.6);
    const b = along(o, d, R + U * 0.6 + len);
    const side: Point = [-d[1], d[0]];
    const w = U * (0.7 + p * 0.6);
    const neck = along(b, d, -U * 2);
    const pts = [
      along(a, side, w * 0.5),
      along(neck, side, w * 0.5),
      along(neck, side, w * 1.3),
      b,
      along(neck, side, -w * 1.3),
      along(neck, side, -w * 0.5),
      along(a, side, -w * 0.5),
    ];
    return (
      <polygon
        points={pts.map((q) => q.join(',')).join(' ')}
        fill={p > 0.75 ? 'var(--z-bad)' : p > 0.4 ? 'var(--z-hold)' : 'var(--z-good)'}
        stroke="var(--z-ink)"
        strokeWidth={stroke}
        strokeLinejoin="round"
      />
    );
  };

  if (live && preview) {
    aimLayer = preview(toShot(dir[0], dir[1], real(power), draft.spin), {
      from,
      power,
      held: pull !== null || keyed,
    });
  } else if (live) {
    const c = arena.cast(now, body, dir[0], dir[1]);
    const bad = c.body >= 0 && !!foul?.(c.body);
    const ink = bad ? 'var(--z-bad)' : 'var(--z-paper)';
    const guideLine = (a: Point, b: Point, color = ink, dash = false) => (
      <g strokeLinecap="round" fill="none">
        <Line a={a} b={b} stroke="var(--z-ink)" strokeOpacity={0.55} strokeWidth={stroke * 2.2} />
        <Line
          a={a}
          b={b}
          stroke={color}
          strokeWidth={stroke * 1.2}
          strokeDasharray={dash ? `${stroke * 2} ${stroke * 3}` : undefined}
        />
      </g>
    );
    const ahead = (o: Point, d: Point, k: number) => {
      const lim = (v: number, u: number, hi: number) =>
        u > 1e-6 ? (hi - v) / u : u < -1e-6 ? -v / u : Infinity;
      return along(
        o,
        d,
        Math.max(0, Math.min(k, lim(o[0], d[0], arena.width), lim(o[1], d[1], arena.height))),
      );
    };
    if (guide === 'hit') {
      const parts = c.body >= 0 ? split(dir, c) : null;
      const target = c.body >= 0 ? now[c.body]! : null;
      let after: Point | null = null;
      let afterLen = 0;
      if (parts) {
        after = parts.after;
        afterLen = reachGuide * 0.5 * Math.sqrt(Math.max(0, 1 - parts.share * parts.share));
      } else if (c.hole < 0 && (arena.options.edges ?? 'walls') !== 'open') {
        const k = 2 * (dir[0] * c.normal[0] + dir[1] * c.normal[1]);
        after = [dir[0] - k * c.normal[0], dir[1] - k * c.normal[1]];
        afterLen = reachGuide * 0.4;
      }
      aimLayer = (
        <g className="z-guide">
          {guideLine(from, c.at)}
          {parts &&
            target &&
            !bad &&
            guideLine(
              target,
              ahead(target, parts.struck, R + reachGuide * (0.35 + 0.65 * parts.share)),
            )}
          {after &&
            afterLen > R * 0.5 &&
            !bad &&
            guideLine(c.at, ahead(c.at, after, afterLen), ink, true)}
          {(c.body >= 0 || c.hole >= 0 || arena.options.edges !== 'open') && (
            <circle
              cx={c.at[0]}
              cy={c.at[1]}
              r={R}
              fill={bad ? 'var(--z-bad)' : 'none'}
              fillOpacity={0.6}
              stroke={ink}
              strokeWidth={stroke * 1.3}
            />
          )}
          {bad && (
            <path
              d={`M${c.at[0] - R / 2} ${c.at[1] - R / 2}l${R} ${R}m0 ${-R}l${-R} ${R}`}
              stroke="var(--z-ink)"
              strokeWidth={stroke * 1.3}
              strokeLinecap="round"
            />
          )}
        </g>
      );
    } else if (guide === 'line') {
      aimLayer = (
        <g className="z-guide">
          {guideLine(from, along(from, dir, Math.min(c.distance, reachGuide)), ink, true)}
        </g>
      );
    } else if (guide === 'half') {
      const half = arena.distanceFor(Math.round(real(power) * 1000)) / 2;
      const blocked = c.hole < 0 && c.distance < half;
      const end = along(from, dir, blocked ? c.distance : half);
      const side: Point = [-dir[1], dir[0]];
      // A faint stretch beyond helps with direction and tells nothing of distance.
      const far = sight === undefined ? 0 : c.hole < 0 ? Math.min(sight, c.distance) : sight;
      aimLayer = (
        <g className="z-guide">
          {far > half && (
            <Line
              a={end}
              b={along(from, dir, far)}
              stroke="var(--z-ink)"
              strokeOpacity={0.55}
              strokeWidth={stroke * 1.3}
              strokeLinecap="round"
              strokeDasharray={`${stroke * 0.5} ${stroke * 3.5}`}
            />
          )}
          <g className="z-guide-reach">{guideLine(from, end)}</g>
          {!blocked && (
            <g className="z-guide-half">
              {guideLine(along(end, side, -R * 0.7), along(end, side, R * 0.7))}
            </g>
          )}
        </g>
      );
    } else if (guide === 'path') {
      const s = toShot(dir[0], dir[1], Math.max(real(power), 0.02), draft.spin);
      const trial = arena.roll(now, body, s, { record: true, until: 3 });
      const pts: string[] = [];
      let gone = 0;
      let prev = from;
      let whole = true;
      const limit = sight ?? long * 0.5;
      for (const fr of trial.track!.frames) {
        const q: Point = [fr[body * 2], fr[body * 2 + 1]];
        if (Number.isNaN(q[0])) break;
        gone += Math.hypot(q[0] - prev[0], q[1] - prev[1]);
        prev = q;
        if (gone > limit) {
          whole = false;
          break;
        }
        pts.push(`${q[0].toFixed(1)},${q[1].toFixed(1)}`);
      }
      aimLayer = (
        <g className="z-guide" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <polyline
            points={pts.join(' ')}
            stroke="var(--z-ink)"
            strokeOpacity={0.5}
            strokeWidth={stroke * 2.4}
          />
          <polyline
            points={pts.join(' ')}
            stroke="var(--z-paper)"
            strokeWidth={stroke * 1.4}
            strokeDasharray={`${stroke * 0.5} ${stroke * 4}`}
          />
          {whole && (pull !== null || keyed) && (
            <circle
              cx={prev[0]}
              cy={prev[1]}
              r={R}
              stroke="var(--z-paper)"
              strokeWidth={stroke * 1.3}
            />
          )}
        </g>
      );
    }
    if (gesture === 'cue') cueLayer = cue(from, dir, pull ?? 0.15);
    else if ((pull !== null || keyed) && guide === 'path') {
      // A band stretched behind the body leaves the path in view.
      const room = (v: number, u: number, hi: number) =>
        u > 1e-6 ? (hi + m - R * 1.5 - v) / u : u < -1e-6 ? (v + m - R * 1.5) / -u : Infinity;
      const back = Math.min(
        R * 2 + power * long * 0.16,
        room(from[0], -dir[0], arena.width),
        room(from[1], -dir[1], arena.height),
      );
      const end = along(from, dir, -Math.max(R, back));
      const tone = power > 0.75 ? 'var(--z-bad)' : power > 0.4 ? 'var(--z-hold)' : 'var(--z-good)';
      cueLayer = (
        <g strokeLinecap="round">
          <Line a={from} b={end} stroke="var(--z-ink)" strokeWidth={R * 1.1} />
          <Line a={from} b={end} stroke={tone} strokeWidth={R * 0.7} />
          <circle
            cx={end[0]}
            cy={end[1]}
            r={R * 1.1}
            fill={tone}
            stroke="var(--z-ink)"
            strokeWidth={stroke * 1.3}
          />
        </g>
      );
    } else if (flicks || (pushes && pull === null && !keyed)) {
      if (place) {
        const u = unit(axis);
        const side: Point = [-u[1], u[0]];
        cueLayer = (
          <g
            fill="none"
            stroke="var(--z-ink)"
            strokeWidth={stroke * 1.6}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {[1, -1].map((k) => {
              const tip = along(from, side, k * R * 2);
              const root = along(from, side, k * R * 1.55);
              const a = along(root, u, R * 0.45);
              const b = along(root, u, -R * 0.45);
              return <path key={k} d={`M${a[0]} ${a[1]}L${tip[0]} ${tip[1]}L${b[0]} ${b[1]}`} />;
            })}
          </g>
        );
      }
    } else if (pull !== null || keyed || guide === 'none') cueLayer = arrow(from, dir, power);
    else
      cueLayer = (
        <circle
          cx={from[0]}
          cy={from[1]}
          r={R * 1.8}
          fill="none"
          stroke="var(--z-paper)"
          strokeWidth={stroke * 1.4}
          strokeDasharray={`${stroke * 2.5} ${stroke * 3}`}
        />
      );
  } else if (roll && coming && t < 0.08 && !preview) {
    const o = shown[coming.body];
    if (o && t < 0) {
      const l = Math.hypot(coming.shot.x, coming.shot.y) || 1;
      const d: Point = [coming.shot.x / l, coming.shot.y / l];
      const p = clamp((coming.shot.power / 1000 - lo) / (hi - lo), 0, 1);
      const k = still() ? 0 : clamp(-t / 0.12, 0, 1);
      cueLayer = gesture === 'cue' ? cue(o, d, p * k) : arrow(o, d, p);
    }
  }

  // Bodies that dropped shrink away where they fell.
  const falling =
    roll && !still()
      ? roll.drops
          .filter((d) => t >= d.t && t < d.t + 0.25)
          .map((d) => {
            const k = (t - d.t) / 0.25;
            const h = d.hole >= 0 ? arena.options.holes![d.hole].at : d.at;
            const p: Point = [d.at[0] + (h[0] - d.at[0]) * k, d.at[1] + (h[1] - d.at[1]) * k];
            const v = f.toView(p);
            return (
              <g
                key={`f${d.body}`}
                transform={`translate(${v[0]} ${v[1]}) scale(${1 - k * 0.7})`}
                opacity={1 - k}
              >
                <BallFace ball={look(d.body)} r={R} />
              </g>
            );
          })
      : null;

  const described = shown
    .map((p, i) => {
      const name = p && look(i).name;
      if (!p || !name) return '';
      const v = f.toView(p);
      return `${name} at ${Math.round((v[0] / f.w) * 100)}% across, ${Math.round((v[1] / f.h) * 100)}% down`;
    })
    .filter(Boolean)
    .join('. ');
  let aiming = '';
  if (live) {
    const c = arena.cast(now, body, dir[0], dir[1]);
    const v = f.dirToView(dir);
    const deg = Math.round((Math.atan2(v[0], -v[1]) * 180) / Math.PI + 360) % 360;
    const what =
      c.body >= 0
        ? (look(c.body).name ?? 'a ball')
        : c.hole >= 0
          ? 'a hole'
          : arena.options.edges === 'open'
            ? 'open table'
            : 'the side';
    aiming = preview
      ? `Aiming ${deg} degrees. Power ${Math.round(power * 100)}%.`
      : `Aiming ${deg} degrees, toward ${what}. Power ${Math.round(power * 100)}%.`;
  }

  const pinned = (under: boolean) =>
    pins?.map((p, i) => {
      if (!!p.under !== under) return null;
      const v = f.toView(p.at);
      return (
        <g key={`p${i}`} transform={`translate(${v[0]} ${v[1]})`} pointerEvents="none">
          {p.art}
        </g>
      );
    });

  return (
    <div
      ref={box}
      className={cx('z-shots', className)}
      data-live={live || undefined}
      data-turned={turned || undefined}
      data-beside={beside || undefined}
      style={vars({ '--z-column': `${column}px` })}
    >
      <svg
        ref={svg}
        className="z-shots-table"
        viewBox={`${-m} ${-m} ${vw} ${vh}`}
        style={{
          width: stance?.width ?? '100%',
          maxWidth: stance ? undefined : ((tall ?? 480) * vw) / vh,
          aspectRatio: `${vw} / ${vh}`,
        }}
        role="application"
        aria-label={label}
        aria-roledescription="aiming table"
        tabIndex={live ? 0 : -1}
        data-live={live || undefined}
        data-rolling={roll ? true : undefined}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={(e) => up(e)}
        onPointerCancel={(e) => up(e, true)}
        onLostPointerCapture={(e) => up(e, true)}
        onContextMenu={(e) => e.preventDefault()}
      >
        <g transform={f.transform}>
          {children ?? <Ground arena={arena} margin={m} />}
          {aimLayer}
        </g>
        {pinned(true)}
        {ghosts?.map((g, i) => {
          const v = f.toView(g.at);
          return (
            <g key={`g${i}`} transform={`translate(${v[0]} ${v[1]})`} opacity={0.45}>
              <BallFace ball={g.ball} r={R} />
            </g>
          );
        })}
        {falling}
        {shown.map((p, i) => {
          if (!p) return null;
          const v = f.toView(p);
          const b = look(i);
          const held = live && !!place && !pushes && i === body;
          return (
            <g key={i} transform={`translate(${v[0]} ${v[1]})`} data-ball={i}>
              {held && !flicks && (
                <circle
                  r={R * 1.9}
                  fill="var(--z-paper)"
                  fillOpacity={0.25}
                  stroke="var(--z-paper)"
                  strokeWidth={stroke * 1.3}
                  strokeDasharray={`${stroke * 3} ${stroke * 3}`}
                />
              )}
              {live && b.target && (
                <circle r={R * 1.4} fill="none" stroke="var(--z-hold)" strokeWidth={stroke * 1.5} />
              )}
              <BallFace ball={b} r={R} />
            </g>
          );
        })}
        <g transform={f.transform} pointerEvents="none">
          {cueLayer}
          {over}
        </g>
        {pinned(false)}
      </svg>
      <PowerBar
        live={live}
        power={power}
        pulling={pull !== null}
        shown={pull !== null || keyed}
        verb={verb}
        onPull={(p) => {
          setKeyed(false);
          setPull(p);
        }}
        onRelease={(p) => {
          if (p !== null && p >= LEAST_PULL) {
            edit({ power: p });
            fire(p);
          } else setPull(null);
        }}
        onStep={strengthen}
        onFire={() => fire(latest.current.power)}
      />
      <p className="z-hidden" aria-live="polite">
        {aiming}
      </p>
      <p className="z-hidden">{roll ? '' : described}</p>
      <div className="z-shots-tools">
        <Roller live={live} angle={draft.angle} upright={beside} onTurn={nudge} />
        {spins && <SpinPick live={live} spin={draft.spin} onSpin={(s) => edit({ spin: s })} />}
        {tools}
      </div>
    </div>
  );
}

/** Plain ground for an arena drawn without children. */
function Ground({ arena, margin }: { arena: Arena; margin: number }) {
  const { width: w, height: h, radius: r, options } = arena;
  return (
    <g>
      <rect
        x={-margin + 1}
        y={-margin + 1}
        width={w + 2 * margin - 2}
        height={h + 2 * margin - 2}
        rx={r}
        fill="var(--z-accent)"
        stroke="var(--z-ink)"
        strokeWidth={r * 0.25}
      />
      {options.zones?.map((z, i) => (
        <polygon
          key={i}
          points={z.outline.map((p) => p.join(',')).join(' ')}
          fill={z.out ? 'var(--z-seat-0)' : 'var(--z-tint)'}
        />
      ))}
      {options.walls?.map((s, i) => (
        <Line
          key={i}
          a={s.from}
          b={s.to}
          stroke="var(--z-ink)"
          strokeWidth={r * 0.4}
          strokeLinecap="round"
        />
      ))}
      {options.posts?.map((p, i) => (
        <circle key={i} cx={p.at[0]} cy={p.at[1]} r={p.r} fill="var(--z-ink)" />
      ))}
      {options.holes?.map((p, i) => (
        <circle key={i} cx={p.at[0]} cy={p.at[1]} r={p.r} fill="var(--z-ink)" />
      ))}
    </g>
  );
}

function PowerBar({
  live,
  power,
  pulling,
  shown,
  verb,
  onPull,
  onRelease,
  onStep,
  onFire,
}: {
  live: boolean;
  power: number;
  pulling: boolean;
  shown: boolean;
  verb: string;
  onPull: (p: number) => void;
  onRelease: (p: number | null) => void;
  onStep: (by: number) => void;
  onFire: () => void;
}) {
  const held = useRef<{ id: number; y: number; len: number; p: number } | null>(null);
  const end = (e: PointerEvent, ok: boolean) => {
    const h = held.current;
    if (!h || h.id !== e.pointerId) return;
    held.current = null;
    onRelease(ok ? h.p : null);
  };
  const pct = Math.round(power * 100);
  const fill = live && shown ? power : 0;
  return (
    <div
      className="z-power"
      role="slider"
      tabIndex={live ? 0 : -1}
      aria-label={`${verb} power`}
      aria-orientation="vertical"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      aria-valuetext={`${pct}%. Press Enter to ${verb.toLowerCase()}.`}
      aria-disabled={!live || undefined}
      data-pulling={pulling || undefined}
      data-hot={fill > 0.75 ? 'hot' : fill > 0.4 ? 'warm' : undefined}
      style={vars({ '--z-pull': fill })}
      onPointerDown={(e) => {
        if (!live || e.button !== 0 || held.current) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        const h = e.currentTarget.getBoundingClientRect().height;
        held.current = { id: e.pointerId, y: e.clientY, len: Math.max(80, h * 0.72), p: 0 };
        onPull(0);
      }}
      onPointerMove={(e) => {
        const h = held.current;
        if (!h || h.id !== e.pointerId) return;
        h.p = clamp((e.clientY - h.y) / h.len, 0, 1);
        onPull(h.p);
      }}
      onPointerUp={(e) => end(e, true)}
      onPointerCancel={(e) => end(e, false)}
      onLostPointerCapture={(e) => end(e, false)}
      onKeyDown={(e: KeyboardEvent) => {
        if (!live) return;
        const by = e.shiftKey ? 0.01 : 0.05;
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') onStep(by);
        else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') onStep(-by);
        else if (e.key === 'Home') onStep(-1);
        else if (e.key === 'End') onStep(1);
        else if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) onFire();
        else return;
        e.preventDefault();
      }}
    >
      <i className="z-power-fill" />
      <i className="z-power-knob">
        {live && shown ? (
          <b>{pct}</b>
        ) : (
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M5 5l5 5 5-5M5 11l5 5 5-5" />
          </svg>
        )}
      </i>
    </div>
  );
}

/** A ridged wheel that turns the aim a little at a time. */
function Roller({
  live,
  angle,
  upright,
  onTurn,
}: {
  live: boolean;
  angle: number;
  upright: boolean;
  onTurn: (by: number) => void;
}) {
  const held = useRef<{ id: number; x: number } | null>(null);
  const [shift, setShift] = useState(0);
  const id = `r${useId().replace(/\W/g, '')}`;
  const drop = () => {
    held.current = null;
  };
  const along = (e: PointerEvent) => (upright ? e.clientY : e.clientX);
  const deg = Math.round((((angle * 180) / Math.PI) % 360) + 360) % 360;
  return (
    <div
      className="z-roller"
      role="slider"
      tabIndex={live ? 0 : -1}
      aria-label="Fine aim"
      aria-orientation={upright ? 'vertical' : 'horizontal'}
      aria-valuemin={0}
      aria-valuemax={360}
      aria-valuenow={deg}
      aria-disabled={!live || undefined}
      onPointerDown={(e) => {
        if (!live || e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        held.current = { id: e.pointerId, x: along(e) };
      }}
      onPointerMove={(e) => {
        const h = held.current;
        if (!h || h.id !== e.pointerId) return;
        const dx = along(e) - h.x;
        h.x = along(e);
        setShift((s) => s + dx);
        // About a twentieth of a degree per pixel. An upright wheel stands left
        // of the table, so rolling it up turns the aim clockwise.
        onTurn((upright ? -dx : dx) * 0.0009);
      }}
      onPointerUp={drop}
      onPointerCancel={drop}
      onLostPointerCapture={drop}
      onKeyDown={(e) => {
        if (!live) return;
        const by = e.shiftKey ? 0.0005 : 0.003;
        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') onTurn(-by);
        else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') onTurn(by);
        else return;
        e.preventDefault();
      }}
    >
      <svg aria-hidden="true">
        <defs>
          <pattern
            id={id}
            width={upright ? 100 : 12}
            height={upright ? 12 : 40}
            patternUnits="userSpaceOnUse"
            patternTransform={upright ? `translate(0 ${shift % 12})` : `translate(${shift % 12} 0)`}
          >
            <rect
              x={upright ? 0 : 5}
              y={upright ? 5 : 9}
              width={upright ? 100 : 2.5}
              height={upright ? 2.5 : 17}
              rx="1.25"
              fill="var(--z-faint)"
            />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill={`url(#${id})`} />
      </svg>
    </div>
  );
}

const SPINS: [number, string][] = [
  [0, 'No spin'],
  [0.8, 'Follow'],
  [-0.8, 'Draw'],
];

function SpinPick({
  live,
  spin,
  onSpin,
}: {
  live: boolean;
  spin: number;
  onSpin: (s: number) => void;
}) {
  const i = Math.max(
    0,
    SPINS.findIndex(([s]) => s === spin),
  );
  const [s, name] = SPINS[i];
  return (
    <button
      type="button"
      className="z-spin"
      disabled={!live}
      aria-label={`Spin: ${name}`}
      onClick={() => onSpin(SPINS[(i + 1) % SPINS.length][0])}
    >
      <svg viewBox="-12 -12 24 24" aria-hidden="true">
        <circle r="10.5" fill="var(--z-paper)" stroke="var(--z-ink)" strokeWidth="2" />
        <circle cy={-s * 6.5} r="3.4" fill={s ? 'var(--z-deep)' : 'var(--z-ink)'} />
      </svg>
      <span>{name}</span>
    </button>
  );
}
