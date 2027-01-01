// Drawing pieces for timing meters, countdowns, landing marks, and `sportPlay`.
import type { ReactNode } from 'react';
import type { Seat } from '../api';
import type { SportSide, SportSpot } from '../play/sport';
import type { ShotMeter, ShotMeterState } from '../play/sportparts';
import type { PlayBall, PlayState, SportPlay } from '../play/sportplay';
import type { SportState, TeamSport } from '../play/team';
import { seatColor } from './base';
import { clockText } from './party';
import type { FieldView } from './playfield';
import { CountdownRing, lookAtSport, type SportLook } from './sport';

const sizeOf = (v: FieldView) => v.size ?? [1000, 600];
const grow = (v: FieldView) => Math.max(1, Math.min(1.3, v.px / 1.2));
const within = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/**
 * A timing meter beside `at`. While idle with `preview`, it shows the zone a
 * shot would get now and outlines `preview`, the widest standing still gives.
 * For `overlay`.
 */
export function ShotMeterBar({
  view,
  at,
  meter,
  state,
  win,
  preview,
  fade = 1,
}: {
  view: FieldView;
  at: SportSpot;
  meter: ShotMeter;
  state: ShotMeterState;
  /** Half the zone in steps. Defaults to the state's. */
  win?: number;
  preview?: number;
  fade?: number;
}) {
  const { peak, most } = meter;
  const rise = state.rise;
  const w0 = win ?? state.win;
  const idle = preview !== undefined;
  const [x, y] = view.at(at.x, at.y);
  const [w, h] = sizeOf(view);
  const k = grow(view);
  const tall = 150 * k;
  const wide = 26 * k;
  const mx = x > w - 100 * k ? x - 48 - wide : x + 48;
  const my = within(y - tall + 30, 8, h - tall - 8);
  const level = (n: number) => my + tall - (within(n, 0, most) / most) * tall;
  const inside = Math.abs(rise - peak) <= w0;
  const zone = (n: number) => ({
    x: mx,
    y: level(peak + n + 0.5),
    width: wide,
    height: level(peak - n - 0.5) - level(peak + n + 0.5),
  });
  const mark = idle ? { 'data-steady': '' } : { 'data-meter': inside ? 'in' : 'out' };
  return (
    <g {...mark} data-win={w0} opacity={fade} pointerEvents="none">
      <rect x={mx} y={my} width={wide} height={tall} rx={9} fill="var(--z-paper)" />
      {idle && preview > w0 && <rect {...zone(preview)} fill="var(--z-good)" fillOpacity={0.3} />}
      <rect {...zone(w0)} fill="var(--z-good)" stroke="var(--z-ink)" strokeWidth={2.5} />
      {!idle && (
        <rect
          x={mx + wide / 2 - 4}
          y={level(rise)}
          width={8}
          height={my + tall - level(rise)}
          rx={4}
          fill="var(--z-ink)"
        />
      )}
      <rect
        x={mx}
        y={my}
        width={wide}
        height={tall}
        rx={9}
        fill="none"
        stroke="var(--z-ink)"
        strokeWidth={4.5}
      />
      {!idle && (
        <rect
          x={mx - 7}
          y={level(rise) - 5}
          width={wide + 14}
          height={10}
          rx={5}
          fill={inside ? 'var(--z-hold)' : 'var(--z-ink)'}
          stroke="var(--z-ink)"
          strokeWidth={3}
        />
      )}
    </g>
  );
}

/** A short word above or below `at`, kept inside the picture. For `overlay`. */
export function SportNote({
  view,
  at,
  text,
  under,
  size = 28,
}: {
  view: FieldView;
  at: SportSpot;
  text: ReactNode;
  under?: boolean;
  size?: number;
}) {
  const [x, y] = view.at(at.x, at.y);
  const [w, h] = sizeOf(view);
  const px = Math.max(size, 13 * view.px);
  const edge = Math.min(w / 2, (typeof text === 'string' ? text.length : 6) * px * 0.32 + 8);
  return (
    <text
      data-note
      x={within(x, edge, w - edge)}
      y={(under && y < h - 100) || y < 100 ? y + 72 : y - 58}
      textAnchor="middle"
      fill="var(--z-ink)"
      stroke="var(--z-paper)"
      strokeWidth={7}
      strokeLinejoin="round"
      paintOrder="stroke"
      pointerEvents="none"
      style={{ font: `800 ${px}px var(--z-display)` }}
    >
      {text}
    </text>
  );
}

/** Early, Perfect, or Late for a moment after a release. For `overlay`. */
export function ReleaseNote({
  view,
  at,
  meter,
  state,
  words = ['Early', 'Perfect', 'Late'],
  under = true,
}: {
  view: FieldView;
  at: SportSpot | undefined;
  meter: ShotMeter;
  state: ShotMeterState;
  words?: [early: string, perfect: string, late: string];
  under?: boolean;
}) {
  if (!at || state.rel === 2 || state.since > meter.rate * 0.7) return null;
  return <SportNote view={view} at={at} text={words[state.rel + 1]} under={under} />;
}

/**
 * A countdown with seconds and a line that shrinks. `steps` and `total` are in
 * steps. With `small` it sits beside a runner. Without `at` it sits at the top
 * middle of the picture. For `overlay`.
 */
export function SportCountdown({
  view,
  at,
  steps,
  total,
  rate = 60,
  label,
  side,
  small,
  low = 5,
  offset = [0, 0],
  ...rest
}: {
  view: FieldView;
  at?: SportSpot;
  steps: number;
  total: number;
  rate?: number;
  /** A word before the time. */
  label?: string;
  /** Colors the line for a side. */
  side?: SportSide;
  small?: boolean;
  /** Seconds left from which it turns urgent. */
  low?: number;
  /** Shift in the picture's units. */
  offset?: [number, number];
  'data-timer'?: string;
}) {
  if (steps < 0) return null;
  const [w, h] = sizeOf(view);
  const px = Math.max(small ? 20 : 26, (small ? 12 : 14) * view.px);
  const secs = Math.ceil(steps / rate);
  const time = total >= 60 * rate ? clockText(secs) : `${secs}s`;
  const text = label ? `${label} ${time}` : time;
  const wide = Math.max(px * (small ? 2.6 : 5), text.length * px * 0.62 + px);
  const tall = px * 1.9;
  const [ax, ay] = at ? view.at(at.x, at.y) : [w / 2, tall / 2 + 10];
  const x = within(ax + offset[0], wide / 2 + 6, w - wide / 2 - 6);
  const y = within(ay + offset[1], tall / 2 + 6, h - tall / 2 - 6);
  const share = total > 0 ? within(steps / total, 0, 1) : 0;
  const urgent = secs <= low;
  const bar = wide - px * 0.8;
  const thick = Math.max(5, px * 0.28);
  return (
    <g
      data-timer={rest['data-timer'] ?? ''}
      data-low={urgent || undefined}
      transform={`translate(${x - wide / 2} ${y - tall / 2})`}
      pointerEvents="none"
    >
      <rect
        width={wide}
        height={tall}
        rx={px * 0.45}
        fill="var(--z-paper)"
        fillOpacity={0.88}
        stroke="var(--z-ink)"
        strokeWidth={urgent ? 3 : 2}
      />
      <text
        x={wide / 2}
        y={px * 0.78}
        textAnchor="middle"
        dominantBaseline="central"
        fill={urgent ? 'var(--z-red)' : 'var(--z-ink)'}
        style={{ font: `800 ${px}px var(--z-display)`, fontVariantNumeric: 'tabular-nums' }}
      >
        {text}
      </text>
      <rect
        x={px * 0.4}
        y={tall - thick - px * 0.25}
        width={bar}
        height={thick}
        rx={thick / 2}
        fill="var(--z-used)"
      />
      <rect
        x={px * 0.4}
        y={tall - thick - px * 0.25}
        width={bar * share}
        height={thick}
        rx={thick / 2}
        fill={
          urgent
            ? 'var(--z-bad)'
            : side !== undefined && side >= 0
              ? seatColor(side)
              : 'var(--z-ink)'
        }
      />
    </g>
  );
}

/** Where a ball will come down, with a ring that closes as `left` runs from 1 to 0. Goes inside the field. */
export function LandingMark({
  at,
  left,
  r = 36,
  fill = 'var(--z-hold)',
}: {
  at: SportSpot;
  left: number;
  r?: number;
  fill?: string;
}) {
  return (
    <g data-land>
      <circle cx={at.x} cy={at.y} r={r} fill={fill} fillOpacity={0.6} />
      <CountdownRing at={at} left={left} r={r * 0.4} close={r * 1.4} />
    </g>
  );
}

export interface PlayLook extends SportLook {
  /** The ball that matters to this player. */
  ball: PlayBall;
  /** This player's runner. */
  mine: SportState['p'][number] | null;
  meter: ShotMeterState | undefined;
  /** Whether this player's meter is running. */
  aiming: boolean;
  /** What the main button does by default. */
  action: ReturnType<SportPlay['action']>;
  /** The usual label for the second button. */
  second: string;
  /** The usual value for `swapButton`. */
  swap: boolean | string;
}

/**
 * `lookAtSport` for `sportPlay`, aware of several balls and landing marks.
 * Give `alt` when the second button does something of its own without the
 * ball, and Switch moves to a third button.
 */
export function lookAtPlay<S extends PlayState>(
  sport: SportPlay<S>,
  s: S,
  me: Seat | null,
  o: {
    done?: boolean;
    held?: boolean;
    /** Overrides whether this player's side attacks. */
    attacking?: boolean;
    flip?: boolean;
    /** Where Switch looks. */
    near?: SportSpot;
    pass?: string;
    alt?: string;
  } = {},
): PlayLook {
  const look = lookAtSport(sport as unknown as TeamSport<S>, s, me, o);
  const seat = look.seat;
  const can = look.live && !!seat && me !== null;
  const ball = seat && me !== null ? sport.focus(s, me) : s.ball;
  const carrying = !!seat && ball.has === seat.on;
  const attacking = o.attacking ?? (sport.several ? carrying : look.attacking);
  const meter = me === null ? undefined : sport.meterOf(s, me);
  const free = can ? sport.free(s, me) : [];
  const pick = (i: number) => ({ id: i, x: s.p[i].x, y: s.p[i].y, r: sport.radius * 1.5 });
  const picks = !can
    ? []
    : carrying
      ? sport
          .members(seat.side)
          .filter((i) => i !== seat.on && !s.p[i].out && !sport.frozen(s, i))
          .map(pick)
      : attacking && !sport.several
        ? []
        : free.map(pick);
  const next =
    can && !carrying && (!attacking || sport.several)
      ? sport.next(s, me, o.near ?? sport.landing(ball) ?? ball)
      : -1;
  const supporting = !sport.several && look.supporting;
  const stuck = look.crowded || (can && !free.length && !carrying);
  const pass = o.pass ?? 'Pass';
  const second = carrying
    ? pass
    : (o.alt ??
      (supporting ? 'Call' : stuck ? 'Dash' : attacking && !sport.several ? pass : 'Switch'));
  return {
    ...look,
    carrying,
    attacking,
    supporting,
    crowded: look.crowded,
    quick: carrying && sport.quick(s, ball),
    next,
    to: can && carrying ? seat.to : -1,
    flip: o.flip ?? look.flip,
    picks,
    ball,
    mine: seat ? s.p[seat.on] : null,
    meter,
    aiming: !!meter && meter.rise > 0,
    action: seat && me !== null ? sport.action(s, me) : 'shoot',
    second,
    swap: o.alt ? (!carrying && free.length ? 'Switch' : false) : second === 'Switch',
  };
}

/** The match clock, possession clock, and freezes of a `sportPlay` match. For `overlay`. */
export function PlayTimers<S extends PlayState>({
  view,
  sport,
  state: s,
  hold = 'Attack',
  match = true,
  place,
}: {
  view: FieldView;
  sport: SportPlay<S>;
  state: S;
  /** Label of the possession clock, or false to hide it. */
  hold?: string | false;
  match?: boolean;
  /** Where the clocks sit. Defaults to the corners of a turned field with keepers, else the top. */
  place?: 'top' | 'corners' | 'middle';
}) {
  const c = s.kit.hold;
  const px = Math.max(26, 14 * view.px);
  const [w, h] = sizeOf(view);
  const both = match && s.clock >= 0 && !!c && hold !== false;
  const where = place ?? (sport.keepers && view.turned ? 'corners' : 'top');
  const tight = where === 'corners' && w < px * 30;
  const shift = where === 'corners' ? w : both ? px * 3.6 : 0;
  const down = where === 'middle' ? h / 2 - px * 0.95 - 10 : 0;
  return (
    <g>
      {match && s.clock >= 0 && (
        <SportCountdown
          view={view}
          steps={s.clock}
          total={s.kit.full}
          rate={sport.rate}
          label={s.extra ? 'OT' : undefined}
          offset={[-shift, down]}
          small={tight}
          data-timer="match"
        />
      )}
      {c && sport.holdClock && hold !== false && (
        <SportCountdown
          view={view}
          steps={c.left}
          total={sport.holdClock.full}
          rate={sport.rate}
          label={tight || (w < px * 16 && hold.length > 6) ? undefined : hold}
          side={c.side}
          offset={[shift, down]}
          small={tight}
          data-timer="hold"
        />
      )}
      {s.kit.ice?.map(
        (n, i) =>
          n > 0 &&
          !!s.p[i].stun && (
            <SportCountdown
              key={i}
              view={view}
              at={s.p[i]}
              steps={s.p[i].stun!}
              total={n}
              rate={sport.rate}
              small
              low={0}
              side={sport.sideOf(i)}
              offset={[0, -(sport.radius + 34)]}
              data-timer="freeze"
            />
          ),
      )}
    </g>
  );
}
