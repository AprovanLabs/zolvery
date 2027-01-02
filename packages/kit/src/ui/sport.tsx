// Drawing pieces for real-time team sports on a `Playfield`. Pieces that take
// `view` go in `overlay` and stay upright. The rest go inside the field.
import {
  createContext,
  type ReactNode,
  type SVGProps,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { Seat } from '../api';
import type { Body } from '../play/physics';
import type { SportSide, SportSpot } from '../play/sport';
import { squadSeats, yieldsSeat } from '../play/squad';
import type { Runner, SportSeat, SportState, TeamSport } from '../play/team';
import { TEAM_NAMES } from '../runtime/teams';
import { useMatch } from '../view/context';
import { seatColor } from './base';
import { clockText } from './party';
import type { FieldPick, FieldView } from './playfield';
import { useTable } from './table';
import { placeTags } from './tags';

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
  /** A short name drawn beside the runner. Inside `RunnerLayer` names keep clear of each other. */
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
  const layer = useContext(LayerContext);
  useLayoutEffect(() => {
    layer?.all.set(layer.i, { x, y, r, tag, dim });
  });
  useLayoutEffect(() => () => layer?.all.drop(layer.i), [layer]);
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
      {tag && !layer && <Tag x={x} y={y - r * 1.7 - tagSize(view) / 2} text={tag} view={view} />}
    </g>
  );
}

const tagSize = (view: FieldView) => Math.max(18, 11 * view.px);

function Tag({
  x,
  y,
  text,
  view,
  dim,
}: {
  x: number;
  y: number;
  text: string;
  view: FieldView;
  dim?: boolean;
}) {
  const size = tagSize(view);
  return (
    <text
      data-tag
      x={x}
      y={y + size * 0.35}
      textAnchor="middle"
      fill="var(--z-ink)"
      stroke="var(--z-paper)"
      strokeWidth={5}
      strokeLinejoin="round"
      paintOrder="stroke"
      opacity={dim ? 0.6 : undefined}
      style={{ font: `700 ${size}px var(--z-body)` }}
    >
      {text}
    </text>
  );
}

interface Figure {
  x: number;
  y: number;
  r: number;
  tag?: string;
  dim?: boolean;
}

/** The figures inside one `RunnerLayer`, so their tags can be placed together. */
function gather() {
  const all = new Map<number, Figure>();
  const heard = new Set<() => void>();
  let version = 0;
  const tell = () => {
    version++;
    for (const f of heard) f();
  };
  return {
    all,
    set(i: number, f: Figure) {
      const o = all.get(i);
      if (o && o.x === f.x && o.y === f.y && o.r === f.r && o.tag === f.tag && o.dim === f.dim)
        return;
      all.set(i, f);
      if (f.tag || o?.tag || [...all.values()].some((q) => q.tag)) tell();
    },
    drop(i: number) {
      if (all.delete(i)) tell();
    },
    hear(f: () => void) {
      heard.add(f);
      return () => {
        heard.delete(f);
      };
    },
    version: () => version,
  };
}
type Gathered = ReturnType<typeof gather>;
const LayerContext = createContext<{ all: Gathered; i: number } | null>(null);

function Tags({ all, view }: { all: Gathered; view: FieldView }) {
  useSyncExternalStore(all.hear, all.version, all.version);
  const kept = useRef(new Map<number, number>()).current;
  const list = [...all.all].sort((a, b) => a[0] - b[0]);
  if (!list.some(([, f]) => f.tag)) return null;
  const h = tagSize(view);
  const places = placeTags(
    list.map(([i, f]) => ({
      x: f.x,
      y: f.y,
      r: f.r,
      w: f.tag ? f.tag.length * h * 0.6 + 6 : 0,
      h,
      was: kept.get(i),
    })),
    view.size,
  );
  return (
    <g pointerEvents="none">
      {list.map(([i, f], k) => {
        const at = places[k];
        if (!at || !f.tag) return null;
        kept.set(i, at.slot);
        return <Tag key={i} x={at.x} y={at.y} text={f.tag} view={view} dim={f.dim} />;
      })}
    </g>
  );
}

function Member({ all, i, children }: { all: Gathered; i: number; children: ReactNode }) {
  const value = useMemo(() => ({ all, i }), [all, i]);
  return (
    <LayerContext.Provider value={value}>
      <g>{children}</g>
    </LayerContext.Provider>
  );
}

/**
 * Draws every runner in play, the lowest on screen last, and their tags over
 * them all where none overlap. For `overlay`.
 */
export function RunnerLayer({
  view,
  runners,
  children,
}: {
  view: FieldView;
  runners: readonly Runner[];
  children: (p: Runner, i: number) => ReactNode;
}) {
  const [all] = useState(gather);
  return (
    <g>
      {runners
        .map((p, i) => ({ p, i, y: view.at(p.x, p.y)[1] }))
        .filter(({ p }) => !p.out)
        .sort((a, b) => a.y - b.y)
        .map(({ p, i }) => (
          <Member key={i} all={all} i={i}>
            {children(p, i)}
          </Member>
        ))}
      <Tags all={all} view={view} />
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
    sides: squadSeats(s).map((t) => t.side),
    flip: seat?.side === 1,
    picks: mates.map((i) => ({ id: i, x: s.p[i].x, y: s.p[i].y, r: sport.radius * 1.5 })),
    ring(i) {
      if (!seat || done) return null;
      if (seat.on === i) return 'mine';
      if (sport.sideOf(i) !== seat.side) return null;
      const k = sport.seatOf(s, i);
      if (s.squad && (k >= s.squad.n || yieldsSeat(s, k))) return null;
      return k >= 0 ? 'mate' : null;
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
  const shared = squadSeats(s).length > 2;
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
      if (
        !t ||
        k === me ||
        (s.squad && k >= s.squad.n) ||
        seats[k]?.bot ||
        s.seats.filter((q) => q.side === t.side).length < 2
      )
        return undefined;
      const who = table.name(k);
      const short = who.length > 9 ? `${who.slice(0, 8)}…` : who;
      return t.ask ? `${short}!` : short;
    },
  };
}
