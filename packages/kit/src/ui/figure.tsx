import { createElement, type ReactElement } from 'react';
import { isAnimal } from '../animals';
import type { Seat } from '../api';
import {
  FIGURE_PAINTS,
  FIGURES,
  type FigureName,
  type FigurePaint,
  isFigure,
  LAYER_PAINTS,
  NATURAL,
} from '../figures';
import { animalColors, animalPaths } from './animal';
import { cx, seatColor, vars } from './base';
import { type ArtShape, keptArt } from './kept';

export type { FigureName };

const css = (p: FigurePaint | undefined) =>
  p === 'stone' || p === 'soot' ? FIGURE_PAINTS[p] : p && `var(--z-${p})`;

const paint = (k: string) => (k === 'b' ? 'var(--z-fill)' : (css(LAYER_PAINTS[k]) ?? 'none'));

const shape = ([tag, traits, inside]: ArtShape, key?: number): ReactElement =>
  createElement(tag, { ...traits, key }, inside?.map(shape));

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
  at,
  turn,
  still,
  label,
  className,
}: {
  name?: FigureName;
  /**
   * In place of `name`, a picture in the game's `art/` folder, such as
   * `rosette` for `art/rosette.svg`. It keeps the colors in its file, except
   * that `currentColor` in an SVG takes the color a figure's body would.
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
  /**
   * Places it inside another `<svg>`, in that drawing's units: left, top,
   * and width.
   */
  at?: readonly [x: number, y: number, size: number];
  /** Rotation in degrees. */
  turn?: number;
  /** Part of the board, such as a mark on a square, so it stays put when pieces move. */
  still?: boolean;
  /** What a screen reader says. Leave out when nearby text says it. */
  label?: string;
  className?: string;
}) {
  const src = art === undefined ? undefined : keptArt(art);
  const tinted = typeof src === 'object' ? src : undefined;
  const layered = name && isFigure(name) ? name : undefined;
  const animal = name && isAnimal(name) ? name : undefined;
  const layers: readonly string[] = own ?? FIGURES[layered ?? 'question'];
  const fill = color ?? (seat === undefined ? undefined : seatColor(seat));
  return (
    <svg
      className={cx('z-figure', className)}
      data-name={src ? art : name}
      data-still={still || undefined}
      viewBox={tinted ? tinted.box : '0 0 48 48'}
      x={at?.[0]}
      y={at?.[1]}
      width={at?.[2]}
      height={at?.[2]}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={{
        ...vars({
          '--z-fill': fill,
          '--z-natural': tinted ? tinted.usual : layered && css(NATURAL[layered]),
          ...(animal && !tinted ? animalColors(animal) : {}),
          '--z-fig': at ? `${at[2]}px` : size === undefined ? undefined : `${size}px`,
        }),
        // Styles for the drawing around it, such as a card's, leave its size alone.
        ...(at ? { width: `${at[2]}px`, height: `${at[2]}px`, maxWidth: 'none' } : {}),
        color: tinted ? 'var(--z-fill)' : undefined,
        rotate: turn ? `${turn}deg` : undefined,
      }}
    >
      {tinted ? (
        shape(tinted.shapes)
      ) : src ? (
        <image href={src as string} width="48" height="48" />
      ) : animal && !own ? (
        animalPaths(animal, 'calm')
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
