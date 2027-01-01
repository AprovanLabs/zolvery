import { type ReactNode, useRef } from 'react';
import type { Seat } from '../api';
import { cx, Piece, seatColor, vars } from './base';
import type { Beats } from './beat';
import { Figure, type FigureName } from './figure';
import { rise, useChange } from './motion';
import { SeatTag, useOnce, useSeatNamed, useSpared } from './named';
import { useSteady } from './steady';

/** The one color a game is built around. `stone` is neutral. */
export type Accent = 'sky' | 'leaf' | 'sand' | 'rose' | 'lilac' | 'sea' | 'clay' | 'stone';
/** A meaning that colors a piece. Leave it out when the color would say nothing. */
export type Tone = 'accent' | 'good' | 'hold' | 'bad' | 'soft';

const tint = (seat?: Seat, color?: string) =>
  vars({ '--z-c-own': color ?? (seat === undefined ? undefined : seatColor(seat)) });
const owned = (seat?: Seat, color?: string) => (seat === undefined && !color ? undefined : true);

/**
 * A short title for a round, a prompt, or the result. `kicker` is the small
 * line above it, and `detail` is a sentence below it that says what to do.
 * It keeps its height as the words change.
 */
export function Heading({
  kicker,
  detail,
  beat,
  children,
  className,
}: {
  kicker?: ReactNode;
  /** One or two plain sentences under the title, such as what counts as a good answer. */
  detail?: ReactNode;
  /** From `useBeat`. Takes the title's place while a move is told. */
  beat?: Beats;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLHeadingElement>(null);
  useSteady(ref, true, 160);
  const told = beat?.now ?? null;
  useChange(told?.id ?? -1, () => told && rise(line.current, 0, 4));
  const below = useOnce(told?.detail || detail);
  const above = useOnce(kicker);
  const title = useSpared(told ? told.text : children);
  return (
    <div
      ref={ref}
      className={cx('z-heading', className)}
      data-beat={told ? (told.tone ?? 'plain') : undefined}
    >
      {kicker != null && <span>{above}</span>}
      <h2 ref={line}>{title}</h2>
      {below != null && below !== false && below !== '' && <p>{below}</p>}
    </div>
  );
}

/**
 * A line or two of words in the house type, for text that `Heading`, `Status`,
 * and `Stat` don't cover. Use it in place of a bare `<p>`.
 * `<Text look="quiet" lines={2}>Three cards left in the deck.</Text>`
 */
export function Text({
  look = 'body',
  tone,
  lines,
  align,
  className,
  children,
}: {
  /** `body` for a sentence, `quiet` for an aside, `label` for a few words over a group, `title` for a short name, `number` for a figure. */
  look?: 'body' | 'quiet' | 'label' | 'title' | 'number';
  /** Colors the words when they carry that meaning. */
  tone?: Exclude<Tone, 'soft'>;
  /** Holds room for this many lines and cuts off the rest, so changing words move nothing. */
  lines?: number;
  /** `start` lines the words up on the left. Centered by default. */
  align?: 'start';
  className?: string;
  children?: ReactNode;
}) {
  const words = useOnce(children);
  return (
    <p
      className={cx('z-text', className)}
      data-look={look}
      data-tone={tone}
      data-align={align}
      data-lines={lines ? true : undefined}
      style={lines ? vars({ '--z-lines': lines }) : undefined}
    >
      {words}
    </p>
  );
}

/** Stacks children top to bottom with even spacing, such as a label over a group inside a `Row`. */
export function Column({
  gap,
  align,
  className,
  children,
}: {
  gap?: 'tight' | 'loose';
  /** `start` lines children up on the left and `stretch` makes each as wide as the column. Centered by default. */
  align?: 'start' | 'stretch';
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={cx('z-column', className)} data-gap={gap} data-align={align}>
      {children}
    </div>
  );
}

/** A row of `Stat`s above the board. Two to four fit on a phone. */
export function Stats({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('z-stats', className)}>{children}</div>;
}

/** One number with a small label, such as `<Stat label="Moves" value={7} />`. */
export function Stat({
  label,
  value,
  figure,
  tone,
  seat,
  big,
}: {
  label: string;
  value: ReactNode;
  figure?: FigureName;
  tone?: Tone;
  seat?: Seat;
  /** For the one number that matters most. */
  big?: boolean;
}) {
  const plain = typeof value === 'number' || typeof value === 'string';
  return (
    <div
      className="z-stat"
      data-tone={tone}
      data-own={owned(seat)}
      data-big={big || undefined}
      style={tint(seat)}
    >
      <span className="z-stat-label">{label}</span>
      <b key={plain ? String(value) : undefined}>
        {figure && <Figure name={figure} />}
        {value}
      </b>
    </div>
  );
}

/** Lays children out side by side and wraps them on narrow screens. */
export function Row({
  children,
  spread,
  columns,
  className,
}: {
  children: ReactNode;
  /** Pushes the first and last child to the edges. */
  spread?: boolean;
  /** Equal columns that stay on one line. */
  columns?: number;
  className?: string;
}) {
  return (
    <div
      className={cx('z-row', className)}
      data-spread={spread || undefined}
      data-columns={columns ? true : undefined}
      style={vars({ '--z-cols': columns })}
    >
      {children}
    </div>
  );
}

/** A framed area for one group of things: a market, a hand of dice, a summary. Most need no `tone`. */
export function Panel({
  title,
  aside,
  tone,
  seat,
  children,
  className,
}: {
  title?: ReactNode;
  /** Shown at the right of the title, such as a `Badge`. */
  aside?: ReactNode;
  tone?: Tone;
  seat?: Seat;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cx('z-panel', className)}
      data-tone={tone}
      data-own={owned(seat)}
      style={tint(seat)}
    >
      {(title != null || aside != null) && (
        <header>
          <h3>{title}</h3>
          {aside}
        </header>
      )}
      {children}
    </section>
  );
}

/** A small pill for a status, a category, or a count. Use `SeatTag` for a player. */
export function Badge({
  children,
  tone,
  figure,
  struck,
}: {
  children: ReactNode;
  tone?: Tone;
  figure?: FigureName;
  /** Crosses it out, for something used up or found. */
  struck?: boolean;
}) {
  return (
    <span className="z-badge" data-tone={tone} data-struck={struck || undefined}>
      {figure && <Figure name={figure} />}
      {children}
    </span>
  );
}

/**
 * Progress toward a goal. Up to 10 steps show as pips and more as a bar.
 * `<Meter label="Lives" value={2} max={3} figure="heart" />`
 */
export function Meter({
  label,
  value,
  max,
  figure,
  bar,
  tone,
  seat,
  hideLabel,
}: {
  label: string;
  value: number;
  max: number;
  /** Draws each pip as this figure. */
  figure?: FigureName;
  /** Always a bar. */
  bar?: boolean;
  tone?: Tone;
  seat?: Seat;
  hideLabel?: boolean;
}) {
  const pips = !bar && max > 0 && max <= 10;
  const share = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  return (
    <span
      className="z-meter"
      role="img"
      aria-label={`${label}: ${value} of ${max}`}
      data-tone={tone}
      data-own={owned(seat)}
      data-bar={!pips || undefined}
      style={tint(seat)}
    >
      {!hideLabel && (
        <span className="z-meter-label">
          {label}
          {!pips && (
            <b>
              {value}/{max}
            </b>
          )}
        </span>
      )}
      {pips ? (
        <span className="z-pips">
          {Array.from({ length: max }, (_, i) => (
            <i key={i} data-on={i < value || undefined} data-figure={figure ? true : undefined}>
              {figure && <Figure name={figure} />}
            </i>
          ))}
        </span>
      ) : (
        <span className="z-track">
          <i style={{ width: `${share * 100}%` }} />
        </span>
      )}
    </span>
  );
}

/**
 * A large pressable tile for one option: an item to buy, a bid, a role.
 * Put several in a `Row`. Without `onClick` it only shows.
 */
export function Tile({
  children,
  caption,
  figure,
  tone,
  seat,
  color,
  selected,
  empty,
  disabled,
  label,
  onClick,
  className,
}: {
  /** The main content: a number, a name, or a few words. */
  children?: ReactNode;
  /** A small line below, such as a price. */
  caption?: ReactNode;
  figure?: FigureName;
  tone?: Tone;
  seat?: Seat;
  color?: string;
  selected?: boolean;
  /** A dashed outline for a place that is still free. */
  empty?: boolean;
  disabled?: boolean;
  /** What a screen reader says, when the content does not say it. */
  label?: string;
  onClick?: () => void;
  className?: string;
}) {
  return (
    <Piece
      base="z-tile"
      {...{ label, onClick, selected, disabled, className }}
      more={{
        'data-tone': tone,
        'data-own': owned(seat, color),
        'data-empty': empty || undefined,
        style: tint(seat, color),
      }}
    >
      {figure && <Figure name={figure} />}
      {children != null && <b>{children}</b>}
      {caption != null && <small>{caption}</small>}
    </Piece>
  );
}

export interface ScoreRow {
  label: ReactNode;
  /** One value, or one per column. */
  value: ReactNode | ReactNode[];
  /** What a screen reader says, when `label` is not text. */
  name?: string;
  /** A total or subtotal. */
  total?: boolean;
  tone?: Tone;
  seat?: Seat;
  selected?: boolean;
  /** Makes the row a button, as in a dice scorecard. */
  onClick?: () => void;
}

/** A list of scores with a label on the left and values on the right. */
export function Scorecard({
  rows,
  columns,
  className,
}: {
  rows: ScoreRow[];
  /** Headings for the value columns. A player's name shows as their mark where `Seats` is shown. */
  columns?: ReactNode[];
  className?: string;
}) {
  const count = Math.max(
    1,
    columns?.length ?? 0,
    ...rows.map((r) => (Array.isArray(r.value) ? r.value.length : 1)),
  );
  const named = useSeatNamed();
  const cells = (value: ScoreRow['value']) =>
    (Array.isArray(value) ? value : [value]).map((v, i) => <b key={i}>{v}</b>);
  return (
    <div
      className={cx('z-scorecard', className)}
      data-many={count > 1 || undefined}
      style={vars({ '--z-cols': count })}
    >
      {columns && (
        <div className="z-score" data-head>
          <span />
          {columns.map((c, i) => {
            const seat = named(c);
            return <b key={i}>{seat === null ? c : <SeatTag seat={seat} />}</b>;
          })}
        </div>
      )}
      {rows.map((r, i) => {
        const props = {
          className: 'z-score',
          'data-total': r.total || undefined,
          'data-tone': r.tone,
          'data-own': owned(r.seat),
          'data-selected': r.selected || undefined,
          style: tint(r.seat),
          'aria-label': r.name,
        };
        const body = (
          <>
            <span>{r.label}</span>
            {cells(r.value)}
          </>
        );
        return r.onClick ? (
          <button key={i} type="button" {...props} aria-pressed={r.selected} onClick={r.onClick}>
            {body}
          </button>
        ) : (
          <div key={i} {...props}>
            {body}
          </div>
        );
      })}
    </div>
  );
}
