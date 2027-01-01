import { afterEach, expect, it, vi } from 'vitest';
import { botWait, HURRY, preferBridge, runLimit, SPEEDS, type Speed } from '../runtime/prefer';
import { animate, occupy, pending } from '../ui/motion';
import { prefer, quicken, receive } from './prefer';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function timed() {
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const run = vi.fn(() => ({ id: '' }));
  animate({ animate: run } as unknown as Element, [], 300, 100);
  return (run.mock.calls[0] as unknown[])[1];
}

it('leaves the pace of real play alone', () => {
  expect(SPEEDS).toEqual({
    relaxed: { ms: 1500, run: 12_000, scale: 1.8 },
    brisk: { ms: 900, run: 7000, scale: 1.3 },
    fast: { ms: 450, run: 3000, scale: 1 },
  });
  for (const speed of Object.keys(SPEEDS) as Speed[]) {
    expect(botWait({ speed: () => speed })).toBe(SPEEDS[speed].ms);
    expect(runLimit({ speed: () => speed })).toBe(SPEEDS[speed].run);
    receive({ speed }, () => {});
    expect(quicken(500)).toBe(500);
  }
  expect(botWait(undefined)).toBe(450);
  expect(timed()).toMatchObject({ duration: 300, delay: 100 });
});

it('ignores a frame that asks to hurry', () => {
  const keep = vi.fn();
  const call = preferBridge(() => null, keep);
  expect(call('match', 'prefer', { hurry: true })).toMatchObject({ ok: false });
  call('match', 'prefer', { auto: true, hurry: true });
  expect(keep.mock.calls).toEqual([[{ auto: true }]]);
  prefer({ hurry: true });
  expect(quicken(500)).toBe(500);
});

it('hurries when the host asks, at the fastest speed only', () => {
  vi.useFakeTimers();
  receive({ speed: 'fast', hurry: true }, () => {});
  expect(quicken(500)).toBe(500 * HURRY.scale);
  expect(timed()).toMatchObject({ duration: 300 * HURRY.scale, delay: 100 * HURRY.scale });
  occupy(400);
  expect(pending()).toBeCloseTo(400);
  vi.advanceTimersByTime(400 * HURRY.scale);
  expect(pending()).toBe(0);
  expect(botWait({ speed: () => 'fast', hurry: () => true })).toBe(HURRY.ms);

  receive({ speed: 'relaxed', hurry: true }, () => {});
  expect(quicken(500)).toBe(500);
  expect(botWait({ speed: () => 'relaxed', hurry: () => true })).toBe(SPEEDS.relaxed.ms);
  expect(botWait({ speed: () => null, hurry: () => true })).toBe(0);
});
