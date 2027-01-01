import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { Animal, type AnimalMood, type AnimalName } from './animal';

const NAMES: AnimalName[] = ['bear', 'duck', 'fox', 'goat', 'mouse', 'owl', 'rabbit', 'turtle'];
const MOODS: AnimalMood[] = ['calm', 'happy', 'sad'];
const paths = (html: string) => [...html.matchAll(/ d="([^"]*)"/g)].map((m) => m[1]);

it('draws each animal inside its canvas with its own face for each mood', () => {
  for (const name of NAMES) {
    const faces = MOODS.map((mood) =>
      paths(renderToStaticMarkup(<Animal name={name} mood={mood} />)),
    );
    expect(new Set(faces.map((f) => f.join())).size).toBe(3);
    for (const d of faces.flat()) {
      const nums = d.match(/-?[\d.]+/g)!.map(Number);
      expect(nums.length % 2).toBe(0);
      expect(Math.min(...nums)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...nums)).toBeLessThanOrEqual(48);
    }
  }
});

it('takes a color and a label', () => {
  const html = renderToStaticMarkup(<Animal name="fox" seat={1} label="Fox" />);
  expect(html).toContain('--z-fill:var(--z-seat-1)');
  expect(html).toContain('aria-label="Fox"');
  expect(renderToStaticMarkup(<Animal name={'yak' as AnimalName} />)).toContain('data-name="bear"');
});
