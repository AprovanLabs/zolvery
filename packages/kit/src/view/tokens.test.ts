import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { preferencesOf } from '../runtime/prefer';
import { receive } from './prefer';
import { readTokens, watchTokens } from './tokens';

afterEach(() => vi.unstubAllGlobals());

const css = (f: string) => readFileSync(new URL(`../ui/${f}`, import.meta.url), 'utf8');
const tokens = css('tokens.css');
const strong = tokens.slice(tokens.indexOf(':root[data-contrast]'));
const usual = tokens.slice(0, tokens.indexOf(':root[data-contrast]'));
const read = (text: string, name: string) =>
  new RegExp(`--z-${name}: (#[0-9a-f]{6});`).exec(text)![1];

type Rgb = number[];
const linear = (hex: string): Rgb =>
  [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
const light = (hex: string) => {
  const [r, g, b] = linear(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: string, b: string) => {
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// Machado, Oliveira, and Fernandes (2009), full severity.
const SIGHT: Record<string, number[][]> = {
  usual: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  protan: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deutan: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritan: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
};

/** A color in Oklab as someone with `sight` sees it. */
function seen(hex: string, sight: number[][]) {
  const c = linear(hex);
  const [r, g, b] = sight.map((m) =>
    Math.min(1, Math.max(0, m[0] * c[0] + m[1] * c[1] + m[2] * c[2])),
  );
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** The distance between the two closest colors. */
function closest(colors: string[], sight: number[][]) {
  const all = colors.map((c) => seen(c, sight));
  let least = Number.POSITIVE_INFINITY;
  all.forEach((a, i) => {
    for (const b of all.slice(i + 1))
      least = Math.min(least, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));
  });
  return least;
}

const SEATS = [0, 1, 2, 3, 4, 5].map((i) => `seat-${i}`);
const OUTCOMES = ['hold', 'good', 'bad'];

it('keeps text readable in high contrast', () => {
  const t = (n: string) => read(strong, n);
  for (const fill of [...SEATS, ...OUTCOMES, 'used', 'soft', 'last', 'dark'])
    expect(ratio(t('ink'), t(fill)), fill).toBeGreaterThan(6);
  expect(ratio(t('muted'), '#ffffff')).toBeGreaterThan(12);
  expect(ratio(t('muted'), t('used'))).toBeGreaterThan(7);
  expect(ratio(t('faint'), '#ffffff')).toBeGreaterThan(4.5);
  expect(ratio(t('rule'), '#ffffff')).toBeGreaterThan(3);
  expect(ratio(t('red'), '#ffffff')).toBeGreaterThan(7);
  expect(ratio(t('red-held'), t('hold'))).toBeGreaterThan(4.5);

  const accents = [
    ...css('pieces.css').matchAll(
      /\[data-contrast\][^{]*\{\s*--z-accent: (#\w{6});\s*--z-deep: (#\w{6});/g,
    ),
  ];
  expect(accents).toHaveLength(8);
  for (const [, accent, deep] of accents) {
    expect(ratio(t('ink'), accent)).toBeGreaterThan(6);
    expect(ratio(deep, '#ffffff')).toBeGreaterThan(7);
  }
});

it('moves colors further apart for every kind of color vision', () => {
  for (const set of [SEATS, OUTCOMES])
    for (const [name, sight] of Object.entries(SIGHT))
      expect(
        closest(
          set.map((n) => read(strong, n)),
          sight,
        ),
        name,
      ).toBeGreaterThan(
        closest(
          set.map((n) => read(usual, n)),
          sight,
        ),
      );
});

it('follows the host and tells canvas views', async () => {
  expect(preferencesOf({ contrast: 'yes' })).toEqual({});
  const marks = new Set<string>();
  vi.stubGlobal('document', {
    documentElement: {
      toggleAttribute: (a: string, on: boolean) => (on ? marks.add(a) : marks.delete(a)),
    },
  });
  vi.stubGlobal('getComputedStyle', () => ({
    getPropertyValue: (n: string) => ` ${n.slice(4)} `,
  }));
  expect(readTokens({} as Element, ['ink', 'seat-1'])).toEqual({ ink: 'ink', 'seat-1': 'seat-1' });

  receive({ contrast: true }, () => {});
  expect(marks.has('data-contrast')).toBe(true);
  const changed = vi.fn();
  const stop = watchTokens(changed);
  receive({ contrast: true, speed: 'brisk' }, () => {});
  await Promise.resolve();
  expect(changed).not.toHaveBeenCalled();
  receive({ contrast: false, speed: 'brisk' }, () => {});
  expect(marks.has('data-contrast')).toBe(false);
  await Promise.resolve();
  expect(changed).toHaveBeenCalledTimes(1);
  stop();
  receive({ contrast: true }, () => {});
  await Promise.resolve();
  expect(changed).toHaveBeenCalledTimes(1);
});
