import type { ReactNode } from 'react';
import {
  ANIMALS,
  type AnimalLayer,
  type AnimalMood,
  type AnimalName,
  type AnimalPaint,
  animalLayers,
  isAnimal,
  LIGHT_BODY,
} from '../animals';
import type { Seat } from '../api';
import { cx, seatColor, vars } from './base';

export type { AnimalMood, AnimalName };

const css = (p: AnimalPaint | undefined) => (p && !p.startsWith('#') ? `var(--z-${p})` : p);

/** The colors an animal has of its own. */
export const animalColors = (name: AnimalName) => ({
  '--z-natural': css(ANIMALS[name].body),
  '--z-animal': css(ANIMALS[name].accent),
});

const PAINT: Record<NonNullable<AnimalLayer['fill']>, string> = {
  b: 'var(--z-fill)',
  l: `color-mix(in srgb, var(--z-fill) ${LIGHT_BODY * 100}%, var(--z-paper))`,
  a: 'var(--z-animal)',
  p: 'var(--z-paper)',
  k: 'var(--z-ink)',
  r: 'var(--z-seat-4)',
};

const made = new Map<string, ReactNode[]>();
export function animalPaths(name: AnimalName, mood: AnimalMood) {
  const id = `${name} ${mood}`;
  let out = made.get(id);
  if (!out) {
    out = animalLayers(name, mood).map((l, i) => (
      <path
        key={i}
        d={l.d}
        fill={l.fill ? PAINT[l.fill] : 'none'}
        stroke={l.lined ? undefined : 'none'}
        strokeWidth={l.width}
        opacity={l.opacity}
      />
    ));
    made.set(id, out);
  }
  return out;
}

/**
 * A friendly animal, such as `<Animal name="fox" mood="happy" />`. It
 * sizes like a `Figure`. Give `seat` or `color` when the fur should tell
 * players apart.
 */
export function Animal({
  name,
  mood = 'calm',
  seat,
  color,
  size,
  label,
  className,
}: {
  name: AnimalName;
  /** Its expression. `calm` by default. */
  mood?: AnimalMood;
  /** Fills the fur with this seat's color. */
  seat?: Seat;
  /** Any CSS color for the fur. Defaults to the animal's own. */
  color?: string;
  /** Width in pixels. */
  size?: number;
  /** What a screen reader says. Leave out when nearby text says it. */
  label?: string;
  className?: string;
}) {
  const kind = isAnimal(name) ? name : 'bear';
  return (
    <svg
      className={cx('z-figure', className)}
      data-name={kind}
      data-mood={mood}
      viewBox="0 0 48 48"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={vars({
        '--z-fill': color ?? (seat === undefined ? undefined : seatColor(seat)),
        ...animalColors(kind),
        '--z-fig': size === undefined ? undefined : `${size}px`,
      })}
    >
      {animalPaths(kind, mood === 'happy' || mood === 'sad' ? mood : 'calm')}
    </svg>
  );
}
