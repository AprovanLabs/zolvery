import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BridgeEvents, ListenState } from 'zolvery/platform';
import { browserRecognizer, nativeRecognizer } from './speech';

let now: Fake;
class Fake {
  lang = '';
  continuous = false;
  interimResults = false;
  maxAlternatives = 1;
  onresult: ((e: any) => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  onstart: (() => void) | null = null;
  start() {
    now = this;
  }
  abort() {}
  hear(...all: [string, boolean][]) {
    this.onresult?.({
      results: all.map(([transcript, isFinal]) => Object.assign([{ transcript }], { isFinal })),
    });
  }
}
const ear = () => ({ partial: vi.fn(), final: vi.fn(), stopped: vi.fn() });

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('passes on each phrase once and restarts', () => {
  const to = ear();
  const stop = browserRecognizer(Fake, true).listen(to);
  now.hear(['move', false]);
  expect(to.partial).toHaveBeenCalledWith('move');
  now.hear(['move left', true]);
  now.hear(['move left', true], ['roll', false]);
  vi.advanceTimersByTime(2000);
  expect(to.final.mock.calls).toEqual([['move left'], ['roll']]);
  const old = now;
  vi.advanceTimersByTime(5000);
  now.onend!();
  vi.advanceTimersByTime(500);
  expect(now).not.toBe(old);
  stop();
  expect(now.onresult).toBeNull();
});

it('gives up when refused or failing', () => {
  const to = ear();
  browserRecognizer(Fake, false).listen(to);
  now.onerror!({ error: 'not-allowed' });
  expect(to.stopped).toHaveBeenCalledWith('blocked');
  browserRecognizer(Fake, false).listen(to);
  for (let i = 1; i <= 5; i++) {
    now.onend!();
    vi.advanceTimersByTime(300 * i);
  }
  expect(to.stopped).toHaveBeenLastCalledWith('failed');
});

it('listens through a native app', async () => {
  let send: (h: BridgeEvents['heard']) => void = () => {};
  let state: ListenState = 'on';
  const listen = vi.fn(async (on: boolean) => (on ? state : ('off' as const)));
  const r = nativeRecognizer({
    offered: async () => true,
    listen,
    on(fn) {
      send = fn;
      return () => {};
    },
  });
  const to = ear();
  const stop = r.listen(to, ['Roll']);
  send({ text: 'ro' });
  send({ text: 'roll', final: true });
  expect(to.partial).toHaveBeenCalledWith('ro');
  expect(to.final).toHaveBeenCalledWith('roll');
  stop();
  expect(listen.mock.calls).toEqual([[true, ['Roll']], [false]]);
  state = 'blocked';
  r.listen(to);
  await vi.advanceTimersByTimeAsync(0);
  expect(to.stopped).toHaveBeenCalledWith('blocked');
});
