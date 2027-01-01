import type { Seat } from '../api';
import {
  FIGURE_PAINTS,
  FIGURES,
  type FigureName,
  type FigurePaint,
  LAYER_PAINTS,
  NATURAL,
} from '../figures';
import { cx, seatColor, vars } from './base';
import { keptArt } from './kept';

export type { FigureName };

const css = (p: FigurePaint | undefined) =>
  p === 'stone' || p === 'soot' ? FIGURE_PAINTS[p] : p && `var(--z-${p})`;

const paint = (k: string) => (k === 'b' ? 'var(--z-fill)' : (css(LAYER_PAINTS[k]) ?? 'none'));

/** A drawing of your own for `Figure`. See its `layers`. */
export type FigureLayers = readonly string[];

/**
 * A drawn piece in the house style, such as `<Figure name="flower" seat={1} />`.
 * It fills a grid cell and is 32px elsewhere. Prefer it to emoji. Give
 * `layers` in place of `name` to draw your own in the same style.
 */
export function Figure({
  name,
  art,
  layers: own,
  seat,
  color,
  size,
  turn,
  label,
  className,
}: {
  name?: FigureName;
  /**
   * In place of `name`, a picture in the game's `art/` folder, such as
   * `rosette` for `art/rosette.svg`. It keeps the colors in its file.
   */
  art?: string;
  /**
   * Your own drawing on a 48 by 48 canvas, as SVG paths drawn in order. The
   * first letter of each picks the paint: `b` body, `p` paper, `k` ink,
   * `s` line, `f` faint line, `l` leaf, `g` gold, `w` wood.
   */
  layers?: FigureLayers;
  /** Fills the body with this seat's color. */
  seat?: Seat;
  /** Any CSS color. Defaults to the thing's usual color or the board's accent. */
  color?: string;
  /** Width in pixels. */
  size?: number;
  /** Rotation in degrees. */
  turn?: number;
  /** What a screen reader says. Leave out when nearby text says it. */
  label?: string;
  className?: string;
}) {
  const src = art === undefined ? undefined : keptArt(art);
  const layers: readonly string[] = own ?? (name && FIGURES[name]) ?? FIGURES.question;
  const fill = color ?? (seat === undefined ? undefined : seatColor(seat));
  return (
    <svg
      className={cx('z-figure', className)}
      data-name={src ? art : name}
      viewBox="0 0 48 48"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={{
        ...vars({
          '--z-fill': fill,
          '--z-natural': name && css(NATURAL[name]),
          '--z-fig': size === undefined ? undefined : `${size}px`,
        }),
        rotate: turn ? `${turn}deg` : undefined,
      }}
    >
      {src ? (
        <image href={src} width="48" height="48" />
      ) : (
        layers.map((layer, i) => (
          <path
            key={own ? i : layer}
            d={layer.slice(1)}
            fill={paint(layer[0])}
            fillRule={name === 'ring' ? 'evenodd' : undefined}
            data-faint={layer[0] === 'f' || undefined}
          />
        ))
      )}
    </svg>
  );
}
