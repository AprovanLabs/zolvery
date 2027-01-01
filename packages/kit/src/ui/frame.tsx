import { type ReactNode, useRef } from 'react';
import { type Box, cx, vars } from './base';
import { FillProvider, useGrowth } from './filling';
import type { Accent } from './pieces';
import type { Material } from './sounds';
import { useSteadyBoard } from './steady';

/**
 * The outer column of a game. Give a new game an `accent`, or `stone` where
 * seat colors fill the board. It colors the pieces inside, tightens the
 * spacing, animates what changes, and grows the board and cards to fill the
 * screen. Tables, panels, rows, and a game's own parts keep their height
 * between turns, so nothing below them jumps.
 */
export function Board({
  width,
  accent,
  material,
  fill = !!accent,
  steady = true,
  className,
  style,
  children,
}: Box & {
  /** Width in pixels. A board that fills grows wider from here. */
  width?: number;
  accent?: Accent;
  /** What the pieces inside sound like. Defaults to `wood`. */
  material?: Material;
  /** Grows grids, cards, and dice to fill spare screen space. On by default with an `accent`. */
  fill?: boolean;
  /** Holds the height of each part between turns. On by default. Turn it off only where parts should shrink as play goes on. */
  steady?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const filler = useGrowth(ref, fill);
  useSteadyBoard(ref, steady);
  return (
    <div
      ref={ref}
      className={cx('z-board', className)}
      data-accent={accent}
      data-material={material}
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

/**
 * Sets `side` beside `children` on a wide screen and beneath them on a
 * narrow one, as for a map with a hand of cards. Give the `Board` a `width`
 * of about 1040.
 */
export function Beside({
  side,
  width = 460,
  className,
  children,
}: {
  /** What stands beside the main part. */
  side: ReactNode;
  /** Width of the side in pixels on a wide screen. */
  width?: number;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={cx('z-beside', className)} style={vars({ '--z-side': `${width}px` })}>
      <div>
        <div className="z-beside-main">{children}</div>
        <div className="z-beside-side">{side}</div>
      </div>
    </div>
  );
}
