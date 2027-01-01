import { expect, it } from 'vitest';
import { sideways } from './orientation';

it('knows a phone held sideways', () => {
  expect(sideways(844, 390, true)).toBe(true);
  expect(sideways(390, 844, true)).toBe(false);
  expect(sideways(390, 844, true, { on: true, width: 844 })).toBe(false);
});

it('leaves computers and tablets alone', () => {
  expect(sideways(844, 390, false)).toBe(false);
  expect(sideways(1180, 820, true)).toBe(false);
});

it('ignores a keyboard that shortens the window', () => {
  expect(sideways(390, 340, true, { on: false, width: 390 })).toBe(false);
  expect(sideways(844, 200, true, { on: true, width: 844 })).toBe(true);
});
