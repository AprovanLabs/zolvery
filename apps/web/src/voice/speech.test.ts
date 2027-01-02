import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BridgeEvents, ListenState } from 'zolvery/platform';
import {
  browserRecognizer,
  type Hearing,
  handedOver,
  keepsListening,
  nativeRecognizer,
} from './speech';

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

it('keeps one session open on Android where Chrome can', () => {
  const android = (v: number) =>
    `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/${v}.0.0.0 Mobile Safari/537.36`;
  expect(keepsListening(android(157))).toBe(true);
  expect(keepsListening(android(156))).toBe(false);
  expect(keepsListening('Mozilla/5.0 (Android 14; Mobile; rv:160.0) Gecko Firefox/160.0')).toBe(
    false,
  );
  expect(keepsListening('Mozilla/5.0 (Macintosh) Version/26.0 Safari/605.1.15')).toBe(true);
});

it('goes back to one phrase a session when continuous ones fail', () => {
  const to = ear();
  const r = browserRecognizer(Fake, true, true);
  let stop = r.listen(to);
  now.onerror!({ error: 'no-speech' });
  vi.advanceTimersByTime(5000);
  now.onend!();
  vi.advanceTimersByTime(500);
  expect(now.continuous).toBe(true);
  now.onerror!({ error: 'audio-capture' });
  vi.advanceTimersByTime(500);
  expect(now.continuous).toBe(false);
  expect(to.stopped).not.toHaveBeenCalled();
  now.onerror!({ error: 'audio-capture' });
  expect(to.stopped).toHaveBeenCalledWith('none');
  stop = r.listen(to);
  expect(now.continuous).toBe(false);
  stop();

  browserRecognizer(Fake, true, true).listen(to);
  for (const want of [true, false]) {
    now.hear(['roll', false]);
    vi.advanceTimersByTime(2000);
    expect(now.continuous).toBe(want);
  }
  expect(to.final.mock.calls).toEqual([['roll'], ['roll']]);

  browserRecognizer(Fake, true, true).listen(to);
  now.onend!();
  vi.advanceTimersByTime(500);
  expect(now.continuous).toBe(false);
});

it('hands one open session to the next listener', () => {
  let inner: ReturnType<typeof ear> | null = null;
  const listen = vi.fn((to: Hearing) => {
    inner = to as ReturnType<typeof ear>;
    return () => {
      inner = null;
    };
  });
  const r = handedOver({ listen });
  const [a, b] = [ear(), ear()];
  let stop = r.listen(a);
  r.hand(stop);
  inner!.final('lost');
  stop = r.listen(b);
  r.free();
  expect(listen).toHaveBeenCalledOnce();
  inner!.final('roll');
  expect(a.final).not.toHaveBeenCalled();
  expect(b.final.mock.calls).toEqual([['roll']]);

  stop();
  expect(inner).toBeNull();

  r.hand(r.listen(a));
  r.free();
  expect(inner).toBeNull();

  r.hand(r.listen(a));
  vi.advanceTimersByTime(10_000);
  expect(inner).toBeNull();

  r.hand(r.listen(a));
  inner!.stopped('failed');
  expect(a.stopped).not.toHaveBeenCalled();
  stop = r.listen(b);
  expect(listen).toHaveBeenCalledTimes(5);
  inner!.stopped('blocked');
  expect(b.stopped).toHaveBeenCalledWith('blocked');
  stop();
  r.listen(a);
  r.close();
  expect(inner).toBeNull();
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
