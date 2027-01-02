import {
  type ButtonHTMLAttributes,
  type CSSProperties,
  type ReactNode,
  type Ref,
  useLayoutEffect,
  useRef,
} from 'react';
import type { Seat } from '../api';
import { pipsOf, tumble } from './motion';

export const cx = (base: string, extra?: string) => (extra ? `${base} ${extra}` : base);
export const vars = (v: Record<string, string | number | undefined>) => v as CSSProperties;

let teams = 0;
/** Gives every seat in this frame its team's color. */
export const colorByTeam = (count: number) => {
  teams = count;
};
/** The color of a seat, or of its team in a game with `teams`, as a CSS value. */
export const seatColor = (seat: Seat) => `var(--z-seat-${teams ? seat % teams : seat % 6})`;

export interface Box {
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
}

export function Button({
  primary,
  className,
  type = 'button',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean }) {
  return (
    <button
      type={type}
      className={cx('z-button', className)}
      data-primary={primary || undefined}
      {...rest}
    />
  );
}

export interface Piece {
  onClick?: () => void;
  selected?: boolean;
  disabled?: boolean;
  className?: string;
}

/** A pressable piece when it has `onClick`, otherwise a plain one. */
export function Piece({
  base,
  label,
  onClick,
  selected,
  disabled,
  className,
  children,
  ref,
  more,
  ...data
}: Piece & {
  /** Further attributes for kit components built on pieces. */
  more?: Record<string, unknown>;
  base: string;
  ref?: Ref<any>;
  label?: string;
  children?: ReactNode;
  'data-down'?: boolean;
  'data-red'?: boolean;
  'data-small'?: boolean;
  'data-face'?: boolean;
  'data-pyramid'?: boolean;
  'data-stick'?: boolean;
  'data-spent'?: boolean;
  'data-die'?: number;
}) {
  const common = { ref, className: cx(base, className), 'aria-label': label, ...data, ...more };
  if (!onClick) {
    return (
      <span role={label ? 'img' : undefined} data-selected={selected || undefined} {...common}>
        {children}
      </span>
    );
  }
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-pressed={selected} {...common}>
      {children}
    </button>
  );
}

/** Marks every other die in the nearest group that holds several, however they are wrapped. */
function alternate(die: HTMLElement | null) {
  for (let group = die?.parentElement; group; group = group.parentElement) {
    const dice = group.querySelectorAll('.z-die');
    if (dice.length > 1) {
      dice.forEach((d, i) => {
        d.toggleAttribute('data-flip', i % 2 === 1);
      });
      return;
    }
  }
  die?.removeAttribute('data-flip');
}

const KERNEL =
  'M24 41C17 41 14 36 11 29 8 22 6 18 6 14 6 7 14 3 24 3s18 4 18 11c0 4-2 8-5 15-3 7-6 12-13 12z';

const COWRIE = 'M24 3c9 0 15 8 15 17 0 9-6 18-12 21h-6C15 38 9 29 9 20 9 11 15 3 24 3z';
const MOUTH = 'M24 8c3.5 4 4.5 9 4 14s-1.5 10-4 14c-2.5-4-3.5-9-3-14s1-10 3-14z';
const TEETH = 'M17 15h3M16.5 21h3M17 27h3M18.5 32.5h2.5M32 15h-3M32.5 21h-3M32 27h-3M30 32.5h-2.5';
const LONG = 'M14 2l11 11v34L14 58 3 47V13z';

/**
 * `pyramid`, `stick`, `kernel`, and `cowrie` draw a die that shows 0 or 1, the
 * stick with its flat side up for 1, the kernel filled in, and the cowrie with
 * its mouth up. `long` draws a long die with pointed ends: 1 to 3 show as
 * strokes, 0 is blank, and any other value shows as a cross. `spent` greys out
 * a die already played. A new `roll` tumbles the die, even onto the same face.
 */
export function Die({
  value,
  pyramid,
  stick,
  kernel,
  cowrie,
  long,
  spent,
  roll,
  ...piece
}: Piece & {
  value: number;
  pyramid?: boolean;
  stick?: boolean;
  kernel?: boolean;
  cowrie?: boolean;
  long?: boolean;
  spent?: boolean;
  /** Names the throw, such as the number of rolls so far. Leave out for a kept die. */
  roll?: string | number | null;
}) {
  const pips = pipsOf(value);
  const ref = useRef<HTMLElement>(null);
  // Runs after every render, since neighbors may have moved.
  useLayoutEffect(() => alternate(ref.current));
  useLayoutEffect(() => {
    const die = ref.current;
    if (roll == null || !die) return;
    const all = [...(die.closest('.z-board') ?? document).querySelectorAll('.z-die')];
    return tumble(die, value, Math.max(0, all.indexOf(die)));
  }, [roll]);
  if (stick) {
    return (
      <Piece
        ref={ref}
        base="z-die"
        label={`Stick showing ${value}`}
        data-stick
        data-die={value}
        data-spent={spent || undefined}
        {...piece}
      >
        <svg viewBox="0 0 22 60" aria-hidden="true">
          <rect x="3" y="3" width="16" height="54" rx="8" />
          <g data-tip data-off={value > 0 ? undefined : true}>
            <rect x="3" y="3" width="16" height="54" rx="8" />
            <circle cx="11" cy="17" r="3.2" />
            <circle cx="11" cy="30" r="3.2" />
            <circle cx="11" cy="43" r="3.2" />
          </g>
        </svg>
      </Piece>
    );
  }
  if (cowrie || long) {
    const cross = long && (value > 3 || value < 0);
    return (
      <Piece
        ref={ref}
        base="z-die"
        label={cowrie ? `Shell showing ${value}` : `Die showing ${cross ? 'X' : value}`}
        data-pyramid
        data-die={value}
        data-spent={spent || undefined}
        more={{ 'data-cowrie': cowrie || undefined, 'data-long': long || undefined }}
        {...piece}
      >
        {cowrie ? (
          <svg viewBox="0 0 48 44" aria-hidden="true">
            <path d={COWRIE} />
            <path data-back d="M16 18c1-5 4-8 8-9" />
            <g data-tip data-off={value > 0 ? undefined : true}>
              <path d={COWRIE} />
              <path data-mouth d={MOUTH} />
              <path data-teeth d={TEETH} />
            </g>
          </svg>
        ) : (
          <svg viewBox="0 0 28 60" aria-hidden="true">
            <path d={LONG} />
            <path
              data-strokes
              d={
                cross
                  ? 'M9 23l10 14M19 23L9 37'
                  : Array.from(
                      { length: value },
                      (_, k) => `M8 ${30 + (k - (value - 1) / 2) * 9}h12`,
                    ).join('')
              }
            />
          </svg>
        )}
      </Piece>
    );
  }
  if (pyramid || kernel) {
    return (
      <Piece
        ref={ref}
        base="z-die"
        label={`Die showing ${value}`}
        data-pyramid
        data-die={value}
        data-spent={spent || undefined}
        {...piece}
      >
        <svg viewBox="0 0 48 44" aria-hidden="true">
          <path d={kernel ? KERNEL : 'M24 3 45 41H3z'} />
          <path
            data-tip
            data-off={value > 0 ? undefined : true}
            d={kernel ? KERNEL : 'M24 3l9.4 17H14.6z'}
          />
        </svg>
      </Piece>
    );
  }
  return (
    <Piece
      ref={ref}
      base="z-die"
      label={`Die showing ${value}`}
      data-die={value}
      data-spent={spent || undefined}
      {...piece}
    >
      {pips ? (
        Array.from({ length: 9 }, (_, i) => (
          <i key={i} data-on={pips.includes(String(i)) || undefined} />
        ))
      ) : (
        <b>{value}</b>
      )}
    </Piece>
  );
}
