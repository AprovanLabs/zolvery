import { afterEach, expect, it, vi } from 'vitest';
import { HttpError } from '../core/http';
import { outcomes, Refused, refusalOf } from './outcomes';

afterEach(() => vi.useRealTimers());

it('writes one line for everything counted in a while', () => {
  vi.useFakeTimers();
  const lines: string[] = [];
  const o = outcomes(1000, (l) => lines.push(l));
  o.flush();
  o.count('sent.web');
  o.count('registered.web');
  o.count('sent.web');
  vi.advanceTimersByTime(999);
  expect(lines).toEqual([]);
  vi.advanceTimersByTime(1);
  expect(lines).toEqual(['Notifications: registered.web=1 sent.web=2']);
  vi.advanceTimersByTime(5000);
  expect(lines).toHaveLength(1);
});

it('names why a registration was refused', () => {
  expect(refusalOf(new Refused('full', 503, 'Full'), 'error')).toBe('full');
  expect(refusalOf(new HttpError(403, 'No'), 'error')).toBe('forbidden');
  expect(refusalOf(new HttpError(429, 'Slow'), 'limited')).toBe('limited');
  expect(refusalOf(new Error('broken'), 'limited')).toBe('error');
});
