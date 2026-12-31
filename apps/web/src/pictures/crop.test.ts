import { expect, it } from 'vitest';
import { centered, clamp, MOST_ZOOM, sideOf } from './crop';

it('keeps the crop inside the picture', () => {
  const size = { width: 400, height: 200 };
  expect(centered(size)).toEqual({ x: 200, y: 100, zoom: 1 });
  expect(clamp(size, { x: -50, y: 500, zoom: 0.5 })).toEqual({ x: 100, y: 100, zoom: 1 });
  expect(clamp(size, { x: 900, y: 0, zoom: 2 })).toEqual({ x: 350, y: 50, zoom: 2 });
  expect(clamp(size, { x: 200, y: 100, zoom: 99 }).zoom).toBe(MOST_ZOOM);
  expect(sideOf(size, 2)).toBe(100);
});
