import { afterEach, expect, it, vi } from 'vitest';
import { botWait, runLimit, SPEEDS } from 'zolvery/runtime';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function open(stored: unknown, window: object = {}) {
  vi.stubGlobal('window', window);
  vi.stubGlobal('localStorage', {
    getItem: () => JSON.stringify(stored),
    setItem: () => {},
  });
  return import('./prefer');
}

it('keeps the pace players chose outside development', async () => {
  const p = await open({ speed: 'fast', hurry: true }, { zolveryHurry: true });
  expect(p.hurry()).toBe(false);
  for (const dev of [undefined, false]) {
    p.allowHurry(dev);
    p.prefer({ hurry: true });
    expect(p.preferred()).toEqual({ speed: 'fast' });
    expect(p.hurry()).toBe(false);
    expect(botWait(p.botDelay)).toBe(SPEEDS.fast.ms);
    expect(runLimit(p.botDelay)).toBe(SPEEDS.fast.run);
  }
});

it('keeps the pace players chose in development without a test', async () => {
  const p = await open({ speed: 'fast' });
  p.allowHurry(true);
  expect(p.hurry()).toBe(false);
  expect(botWait(p.botDelay)).toBe(SPEEDS.fast.ms);
});

it('hurries only the fastest speed under browser tests', async () => {
  const p = await open({ speed: 'fast' }, { zolveryHurry: true });
  p.allowHurry(true);
  expect(p.hurry()).toBe(true);
  expect(botWait(p.botDelay)).toBeLessThan(SPEEDS.fast.ms);
  expect(runLimit(p.botDelay)).toBeLessThan(SPEEDS.fast.run);
  p.prefer({ speed: 'brisk' });
  expect(p.hurry()).toBe(false);
  expect(botWait(p.botDelay)).toBe(SPEEDS.brisk.ms);
  expect(p.hurry('fast')).toBe(true);
});
