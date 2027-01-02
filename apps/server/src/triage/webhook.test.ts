import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { TriageEvent } from 'zolvery/platform';
import { BUDGET } from '../core/config';
import { webhook } from './webhook';

const L = BUDGET.triage;
const limits = { ...L };
const to = { url: 'https://receiver.example/hook', key: 'test-key', gapMs: L.gapMs };

let logged: string[];
beforeEach(() => {
  vi.useFakeTimers();
  logged = [];
  for (const level of ['warn', 'error'] as const)
    vi.spyOn(console, level).mockImplementation((...a) => void logged.push(a.join(' ')));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  Object.assign(L, limits);
});

/** Answers each call with the next status, then with the last. 0 fails to connect. */
function receiver(...statuses: number[]) {
  const sent: [number, number][] = [];
  const fetcher = (async (_: string, init: RequestInit) => {
    const e: TriageEvent = JSON.parse(String(init.body));
    sent.push([e.firstId, e.lastId]);
    const status = statuses.length > 1 ? statuses.shift()! : statuses[0];
    if (!status) throw new TypeError(`fetch failed for ${to.url}`);
    return new Response('{}', { status });
  }) as typeof fetch;
  return { sent, hook: webhook(to, fetcher) };
}
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

it('gathers a burst into one webhook and spaces the next', async () => {
  const { sent, hook } = receiver(200);
  for (let id = 1; id <= 50; id++) hook.arrived(id);
  await pass(L.waitMs - 1);
  expect(sent).toEqual([]);
  await pass(1);
  expect(sent).toEqual([[1, 50]]);

  for (let id = 51; id <= 100; id++) {
    hook.arrived(id);
    await pass(1000);
  }
  await pass(L.gapMs - 50_000 - 1);
  expect(sent).toHaveLength(1);
  await pass(1);
  expect(sent).toEqual([
    [1, 50],
    [51, 100],
  ]);
  await pass(L.gapMs * 4);
  expect(sent).toHaveLength(2);
  expect(vi.getTimerCount()).toBe(0);
});

it('keeps a steady flood to one webhook per gap', async () => {
  const { sent, hook } = receiver(200);
  const hour = 3600_000;
  for (let t = 0, id = 1; t < hour; t += 5000) {
    hook.arrived(id++);
    await pass(5000);
  }
  expect(sent.length).toBeLessThanOrEqual(Math.ceil(hour / L.gapMs));
  for (let i = 1; i < sent.length; i++) expect(sent[i][0]).toBe(sent[i - 1][1] + 1);
  await hook.close();
});

it('tries again after passing failures, with what arrived meanwhile', async () => {
  const { sent, hook } = receiver(503, 0, 200);
  hook.arrived(7);
  await pass(L.waitMs);
  expect(sent).toEqual([[7, 7]]);
  hook.arrived(8);
  await pass(L.retryMs);
  expect(sent).toEqual([
    [7, 7],
    [7, 8],
  ]);
  await pass(L.retryMs * 2 - 1);
  expect(sent).toHaveLength(2);
  await pass(1);
  expect(sent).toHaveLength(3);
  await pass(L.gapMs * 2);
  expect(sent).toHaveLength(3);
  expect(logged.join()).not.toContain('receiver.example');
});

it('gives up after a few attempts and covers that feedback in the next', async () => {
  const { sent, hook } = receiver(500);
  hook.arrived(1);
  await pass(L.gapMs * 4);
  expect(sent).toHaveLength(L.attempts);
  expect(logged.at(-1)).toContain('Gave up on feedback 1 to 1');
  hook.arrived(2);
  await pass(L.waitMs);
  expect(sent.at(-1)).toEqual([1, 2]);
  await hook.close();
});

it('does not press a receiver that refuses or redirects', async () => {
  for (const status of [302, 400, 401, 404, 429]) {
    const { sent, hook } = receiver(status);
    hook.arrived(1);
    await pass(L.waitMs);
    hook.arrived(2);
    await pass(L.gapMs - 1);
    expect(sent, String(status)).toHaveLength(1);
    await hook.close();
  }
});

it('gives a slow receiver only so long', async () => {
  vi.useRealTimers();
  Object.assign(L, { waitMs: 1, callMs: 20, retryMs: 1, attempts: 2 });
  let calls = 0;
  const hook = webhook(to, ((_: string, init: RequestInit) => {
    calls++;
    return new Promise((_, no) => init.signal!.addEventListener('abort', () => no(new Error())));
  }) as typeof fetch);
  hook.arrived(1);
  await expect
    .poll(() => logged.at(-1))
    .toBe('Feedback webhook timed out. Gave up on feedback 1 to 1.');
  expect(calls).toBe(2);
  await hook.close();
});

it('stops when closed', async () => {
  const idle = receiver(200);
  idle.hook.arrived(1);
  await idle.hook.close();
  idle.hook.arrived(2);
  await pass(L.gapMs);
  expect(idle.sent).toEqual([]);

  const retrying = receiver(500);
  retrying.hook.arrived(1);
  await pass(L.waitMs);
  await retrying.hook.close();
  expect(vi.getTimerCount()).toBe(0);
  expect(retrying.sent).toHaveLength(1);
});
