import {
  type ButtonHTMLAttributes,
  type CSSProperties,
  type ReactNode,
  type Ref,
  useLayoutEffect,
  useRef,
} from 'react';
import type { Seat } from '../api';

export const cx = (base: string, extra?: string) => (extra ? `${base} ${extra}` : base);
export const vars = (v: Record<string, string | number | undefined>) => v as CSSProperties;

/** The color of a seat, as a CSS value. */
export const seatColor = (seat: Seat) => `var(--z-seat-${seat % 6})`;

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
  'data-spent'?: boolean;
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

const PIPS = ['', '4', '08', '048', '0268', '02468', '023568'];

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

/** `pyramid` draws a die that shows 0 or 1. `spent` greys out a die already played. */
export function Die({
  value,
  pyramid,
  spent,
  ...piece
}: Piece & { value: number; pyramid?: boolean; spent?: boolean }) {
  const pips = PIPS[value];
  const ref = useRef<HTMLElement>(null);
  // Runs after every render, since neighbors may have moved.
  useLayoutEffect(() => alternate(ref.current));
  if (pyramid) {
    return (
      <Piece
        ref={ref}
        base="z-die"
        label={`Die showing ${value}`}
        data-pyramid
        data-spent={spent || undefined}
        {...piece}
      >
        <svg viewBox="0 0 48 44" aria-hidden="true">
          <path d="M24 3 45 41H3z" />
          {value > 0 && <path data-tip d="M24 3l9.4 17H14.6z" />}
        </svg>
      </Piece>
    );
  }
  return (
    <Piece
      ref={ref}
      base="z-die"
      label={`Die showing ${value}`}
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
