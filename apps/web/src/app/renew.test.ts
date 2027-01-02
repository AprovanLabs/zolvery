import { expect, it, vi } from 'vitest';
import { forgetOnRenew, onRenew, renew, renewable } from './renew';

it('renews everything on the page and says whether it worked', async () => {
  const heard: string[] = [];
  forgetOnRenew(() => heard.push('forget'));
  const side = onRenew((why) => heard.push(why));
  expect(renewable()).toBe(false);
  let works = true;
  const main = onRenew(async () => {
    if (!works) throw new Error('down');
  }, true);
  expect(renewable()).toBe(true);
  const first = renew('pulled');
  expect(renew('back')).toBe(first);
  expect(await first).toBe(true);
  expect(heard).toEqual(['forget', 'pulled']);
  works = false;
  expect(await renew('pulled')).toBe(false);
  side();
  main();
  expect(renewable()).toBe(false);
});

it('gives up waiting after a while', async () => {
  vi.useFakeTimers();
  const off = onRenew(() => new Promise(() => {}), true);
  const done = renew('pulled');
  await vi.advanceTimersByTimeAsync(10_000);
  expect(await done).toBe(false);
  off();
  vi.useRealTimers();
});
