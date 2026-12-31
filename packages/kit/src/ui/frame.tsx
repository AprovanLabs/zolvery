import { type ReactNode, useRef } from 'react';
import { type Box, cx, vars } from './base';
import { FillProvider, useGrowth } from './filling';
import type { Accent } from './pieces';

/**
 * The outer column of a game. Give a new game an `accent`, or `stone` where
 * seat colors fill the board. It colors the pieces inside, tightens the
 * spacing, animates what changes, and grows the board and cards to fill the
 * screen.
 */
export function Board({
  width,
  accent,
  fill = !!accent,
  className,
  style,
  children,
}: Box & {
  /** Width in pixels. A board that fills grows wider from here. */
  width?: number;
  accent?: Accent;
  /** Grows grids, cards, and dice to fill spare screen space. On by default with an `accent`. */
  fill?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const filler = useGrowth(ref, fill);
  return (
    <div
      ref={ref}
      className={cx('z-board', className)}
      data-accent={accent}
      data-fill={filler ? true : undefined}
      style={{ ...vars({ '--z-width': width && `${width}px` }), ...style }}
    >
      <FillProvider filler={filler}>{children}</FillProvider>
    </div>
  );
}

export function Choice<T extends string | number>({
  label,
  options,
  value,
  onChange,
  disabled,
}: {
  label: string;
  options: readonly (T | { value: T; label: ReactNode })[];
  value: T | null;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="z-choice" aria-label={label} disabled={disabled}>
      {options.map((o) => {
        const opt = typeof o === 'object' ? o : { value: o, label: o };
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={opt.value === value}
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
          </button>
        );
      })}
    </fieldset>
  );
}
