// Drawing pieces for real-time team sports on a `Playfield`. Pieces that take
// `view` go in `overlay` and stay upright. The rest go inside the field.
import type { ReactNode, SVGProps } from 'react';
import type { Seat } from '../api';
import type { Body } from '../play/physics';
import type { SportSide, SportSpot } from '../play/sport';
import type { Runner, SportSeat, SportState, TeamSport } from '../play/team';
import { TEAM_NAMES } from '../runtime/teams';
import { useMatch } from '../view/context';
import { seatColor } from './base';
import { clockText } from './party';
import type { FieldPick, FieldView } from './playfield';
import { useTable } from './table';

type Marks = Omit<SVGProps<SVGGElement>, 'from' | 'to' | 'fill' | 'children'>;

/** The angle in degrees at which direction (dx, dy) on the field points in the picture. */
export function fieldAngle(view: FieldView, x: number, y: number, dx: number, dy: number): number {
  const [ax, ay] = view.at(x, y);
  const [bx, by] = view.at(x + dx, y + dy);
  return (Math.atan2(by - ay, bx - ax) * 180) / Math.PI;
}

/** The shape that tells sides apart without color: a dot for side 0, a square for side 1. */
export function SideMark({
  side,
  x,
  y,
  r = 7,
}: {
  side: SportSide;
  x: number;
  y: number;
  r?: number;
}) {
  const h = r * 0.93;
  return side ? (
    <rect x={x - h} y={y - h} width={h * 2} height={h * 2} rx={r * 0.3} fill="var(--z-ink)" />
  ) : (
    <circle cx={x} cy={y} r={r} fill="var(--z-ink)" />
  );
}

export interface RunnerFigureProps extends Marks {
  view: FieldView;
  at: SportSpot & { fx?: number; fy?: number };
  side: SportSide;
  /** Radius in field units. Defaults to 20. */
  r?: number;
  /** `mine` rings the runner this player steers, `mate` one another person on their side steers. */
  ring?: 'mine' | 'mate' | null;
  /** Fades the runner, as when stunned. */
  dim?: boolean;
  /** A short name drawn above the runner. */
  tag?: string;
  /** SVG held by the runner, drawn around (0, 0) and turned to face along +x. */
  held?: ReactNode;
  /** Degrees added to the facing of `held`. */
  swing?: number;
}

/** A player on the field, in its side's color and shape. For `overlay`. */
export function RunnerFigure({
  view,
  at,
  side,
  r = 20,
  ring,
  dim,
  tag,
  held,
  swing = 0,
  ...rest
}: RunnerFigureProps) {
  const [x, y] = view.at(at.x, at.y);
  const k = r / 20;
  return (
    <g {...rest} opacity={dim ? 0.6 : 1}>
      {ring && (
        <circle
          cx={x}
          cy={y}
          r={r + 10 * k}
          fill={ring === 'mine' ? 'var(--z-hold)' : 'var(--z-paper)'}
          stroke="var(--z-ink)"
          strokeWidth={ring === 'mine' ? 3.5 : 2.5}
        />
      )}
      {held && (
        <g
          transform={`translate(${x} ${y}) rotate(${fieldAngle(view, at.x, at.y, at.fx ?? 1, at.fy ?? 0) + swing})`}
        >
          {held}
        </g>
      )}
      <circle cx={x} cy={y + 5 * k} r={r + 1} fill="var(--z-ink)" />
      <circle
        cx={x}
        cy={y}
        r={r}
        fill={seatColor(side)}
        stroke="var(--z-ink)"
        strokeWidth={4.5 * k}
      />
      <SideMark side={side} x={x} y={y} r={7 * k} />
      {tag && (
        <text
          x={x}
          y={y - r - 20 * k}
          textAnchor="middle"
          fill="var(--z-ink)"
          stroke="var(--z-paper)"
          strokeWidth={5}
          paintOrder="stroke"
          style={{ font: `700 ${Math.max(18, 11 * view.px)}px var(--z-body)` }}
        >
          {tag}
        </text>
      )}
    </g>
  );
}

/** Draws every runner in play, the lowest on screen last. For `overlay`. */
export function RunnerLayer({
  view,
  runners,
  children,
}: {
  view: FieldView;
  runners: readonly Runner[];
  children: (p: Runner, i: number) => ReactNode;
}) {
  return (
    <g>
      {runners
        .map((p, i) => ({ p, i, y: view.at(p.x, p.y)[1] }))
        .filter(({ p }) => !p.out)
        .sort((a, b) => a.y - b.y)
        .map(({ p, i }) => (
          <g key={i}>{children(p, i)}</g>
        ))}
    </g>
  );
}

/**
 * A ball, puck, or disc. With height `z` it rises above its shadow, by `lift`
 * for each unit. `children` draws marks such as seams around (0, 0), given
 * the radius drawn. For `overlay`.
 */
export function SportBallMark({
  view,
  at,
  r = 10,
  fill = 'var(--z-ink)',
  lift = 0.6,
  children,
  ...rest
}: Marks & {
  view: FieldView;
  at: SportSpot & { z?: number };
  r?: number;
  fill?: string;
  lift?: number;
  children?: (r: number) => ReactNode;
}) {
  const [x, y] = view.at(at.x, at.y);
  const z = Math.max(0, at.z ?? 0);
  const grown = r * (1 + Math.min(0.8, z / 400));
  return (
    <g {...rest}>
      {z > 0 && (
        <ellipse
          cx={x}
          cy={y}
          rx={r}
          ry={r * 0.6}
          fill="var(--z-ink)"
          opacity={Math.max(0.12, 0.35 - z / 1200)}
        />
      )}
      <circle
        cx={x}
        cy={y - z * lift}
        r={grown}
        fill={fill}
        stroke={fill === 'var(--z-ink)' ? 'var(--z-paper)' : 'var(--z-ink)'}
        strokeWidth={3}
      />
      {children && <g transform={`translate(${x} ${y - z * lift})`}>{children(grown)}</g>}
    </g>
  );
}

/** A streak behind a fast ball. Goes inside the field. */
export function SportTrail({
  ball,
  r = 9,
  from = 300,
  bright,
}: {
  ball: Body;
  r?: number;
  /** Speed above which it shows. */
  from?: number;
  bright?: boolean;
}) {
  if (Math.hypot(ball.vx, ball.vy) <= from) return null;
  return (
    <line
      x1={ball.x - ball.vx * 0.09}
      y1={ball.y - ball.vy * 0.09}
      x2={ball.x}
      y2={ball.y}
      stroke={bright ? 'var(--z-hold)' : 'var(--z-ink)'}
      strokeOpacity={bright ? 1 : 0.15}
      strokeWidth={r * 1.7}
      strokeLinecap="round"
    />
  );
}

/** A dashed ring around a target, with a dotted line from `from`. Goes inside the field. */
export function TargetMark({
  at,
  from,
  r = 30,
  ...rest
}: Marks & { at: SportSpot; from?: SportSpot; r?: number }) {
  return (
    <g {...rest}>
      {from && (
        <line
          x1={from.x}
          y1={from.y}
          x2={at.x}
          y2={at.y}
          stroke="var(--z-ink)"
          strokeOpacity={0.45}
          strokeWidth={4}
          strokeDasharray="4 14"
          strokeLinecap="round"
        />
      )}
      <circle
        cx={at.x}
        cy={at.y}
        r={r}
        fill="none"
        stroke="var(--z-ink)"
        strokeOpacity={0.6}
        strokeWidth={3.5}
        strokeDasharray="9 8"
      />
    </g>
  );
}

/**
 * A ring that shows time left, from 1 down to 0. By default it unwinds around
 * `r`. With `close`, it shrinks from `close` to `r`, as for a landing ball.
 */
export function CountdownRing({
  at,
  left,
  r = 30,
  close,
  color = 'var(--z-ink)',
}: {
  at: SportSpot;
  left: number;
  r?: number;
  close?: number;
  color?: string;
}) {
  const k = Math.max(0, Math.min(1, left));
  if (close !== undefined)
    return (
      <g fill="none" stroke={color}>
        <circle cx={at.x} cy={at.y} r={r} strokeWidth={3} strokeOpacity={0.5} />
        <circle cx={at.x} cy={at.y} r={r + (close - r) * k} strokeWidth={4} />
      </g>
    );
  const round = 2 * Math.PI * r;
  return (
    <circle
      cx={at.x}
      cy={at.y}
      r={r}
      fill="none"
      stroke={color}
      strokeWidth={5}
      strokeDasharray={`${round * k} ${round}`}
      transform={`rotate(-90 ${at.x} ${at.y})`}
    />
  );
}

/** The match clock, drawn faintly on the field. For `overlay`. */
export function SportTimer({
  view,
  at,
  steps,
  rate = 60,
  note,
}: {
  view: FieldView;
  at: SportSpot;
  /** Steps left. Below 0 shows only the note. */
  steps: number;
  rate?: number;
  note?: string;
}) {
  const [x, y] = view.at(at.x, at.y);
  return (
    <g data-clock textAnchor="middle" dominantBaseline="central" fill="var(--z-faint)">
      {steps >= 0 && (
        <text x={x} y={y - 10} style={{ font: '800 52px var(--z-display)' }}>
          {clockText(Math.ceil(steps / rate))}
        </text>
      )}
      {note && (
        <text
          x={x}
          y={steps >= 0 ? y + 32 : y}
          fill="var(--z-muted)"
          style={{ font: '700 23px var(--z-body)' }}
        >
          {note}
        </text>
      )}
    </g>
  );
}

export interface SportLook {
  /** This player's seat in the match, or null for someone watching. */
  seat: SportSeat | null;
  side: SportSide | null;
  /** Whether play is running. */
  live: boolean;
  /** Whether this player's runner holds the ball. */
  carrying: boolean;
  /** Whether this player's side holds or passes the ball. */
  attacking: boolean;
  /** Whether a quick shot is on. */
  quick: boolean;
  /** Whether another seat on this player's side carries the ball, so the second button asks for it. */
  supporting: boolean;
  /** Whether every teammate has a seat of their own, so there is nobody to switch to. */
  crowded: boolean;
  /** The runner Switch would take, or -1. */
  next: number;
  /** The runner a pass would go to, or -1. */
  to: number;
  /** Each seat's side, for `Seats`. */
  sides: SportSide[];
  /** `flip` for `Playfield`. */
  flip: boolean;
  /** Teammates to tap, for `Playfield`. */
  picks: FieldPick[];
  ring(i: number): 'mine' | 'mate' | null;
}

/** What the player in seat `me` should see of a `teamSport` match. */
export function lookAtSport<S extends SportState>(
  sport: TeamSport<S>,
  s: S,
  me: Seat | null,
  o: { done?: boolean; held?: boolean } = {},
): SportLook {
  const seat = me === null ? null : (s.seats[me] ?? null);
  const done = !!o.done || s.over;
  const live = s.phase === 'play' && !done && !o.held;
  const b = s.ball;
  const carrying = !!seat && b.has === seat.on;
  const attacking = !!seat && sport.attacking(s, seat.side);
  const can = live && !!seat && me !== null;
  const mates = !can
    ? []
    : carrying
      ? sport.members(seat.side).filter((i) => i !== seat.on && !s.p[i].out)
      : attacking
        ? []
        : sport.free(s, me);
  return {
    seat,
    side: seat?.side ?? null,
    live,
    carrying,
    attacking,
    quick: carrying && sport.quick(s),
    supporting:
      !!seat && b.has >= 0 && !carrying && b.side === seat.side && sport.seatOf(s, b.has) >= 0,
    crowded: !!seat && sport.crowded(s, seat.side),
    next: can && !attacking ? sport.next(s, me) : -1,
    to: can && carrying ? seat.to : -1,
    sides: s.seats.map((t) => t.side),
    flip: seat?.side === 1,
    picks: mates.map((i) => ({ id: i, x: s.p[i].x, y: s.p[i].y, r: sport.radius * 1.5 })),
    ring(i) {
      if (!seat || done) return null;
      if (seat.on === i) return 'mine';
      return sport.sideOf(i) === seat.side && sport.seatOf(s, i) >= 0 ? 'mate' : null;
    },
  };
}

/**
 * Names for the sides and runners of a `teamSport` match. A side with one
 * seat goes by that player's name, and a shared side by its team's.
 */
export function useSportNames<S extends SportState>(sport: TeamSport<S>, s: S, me: Seat | null) {
  const table = useTable();
  const { seats } = useMatch();
  const shared = s.seats.length > 2;
  const mine = me === null ? null : (s.seats[me]?.side ?? null);
  const only = (side: SportSide) => s.seats.findIndex((t) => t.side === side);
  const name = (side: SportSide) => (shared ? (TEAM_NAMES[side] ?? '') : table.name(only(side)));
  return {
    name,
    /** `You score`, `Ada scores`, `Your team scores`, or `They score`. */
    say(side: SportSide, plain: string, third: string) {
      if (!shared) return table.say(only(side), plain, third);
      if (mine === null) return `${name(side)} ${third}`;
      return side === mine ? `Your team ${third}` : `They ${plain}`;
    },
    /** The `tag` for runner `i`: who else steers it when several seats share its side. */
    tag(i: number): string | undefined {
      if (!shared) return undefined;
      const k = sport.seatOf(s, i);
      const t = s.seats[k];
      if (!t || k === me || seats[k]?.bot || s.seats.filter((q) => q.side === t.side).length < 2)
        return undefined;
      const who = table.name(k);
      const short = who.length > 9 ? `${who.slice(0, 8)}…` : who;
      return t.ask ? `${short}!` : short;
    },
  };
}
