import type { ButtonHTMLAttributes, CSSProperties, ReactNode, Ref } from 'react';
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
  ...data
}: Piece & {
  base: string;
  ref?: Ref<any>;
  label?: string;
  children?: ReactNode;
  'data-down'?: boolean;
  'data-red'?: boolean;
  'data-small'?: boolean;
  'data-face'?: boolean;
}) {
  const common = { ref, className: cx(base, className), 'aria-label': label, ...data };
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
