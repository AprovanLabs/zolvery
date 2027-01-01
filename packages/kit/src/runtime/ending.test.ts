import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Observation, Result } from '../api';
import { holds } from '../view/ending';
import { BRIDGE_NAMESPACE } from './bridge';
import { BRIDGE_HOLD, endingFor, HOLD_LIMITS, type HoldCall } from './ending';
import type { MatchHost } from './host';

const WON: Result = { winners: [0] };

function match(result: Result | null = null) {
  let now = { seq: 3, result } as Observation;
  const listeners = new Set<() => void>();
  const host: MatchHost = {
    get: () => now,
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    move: async () => ({ ok: true }),
    close() {},
  };
  const ending = endingFor(host);
  const call = ending.bridge(() => 'next');
  const say = (c: HoldCall) => call(BRIDGE_NAMESPACE, BRIDGE_HOLD, { ...c });
  const ended = vi.fn();
  const view = holds(say, ended);
  const set = (seq: number, r: Result | null = null) => {
    now = { seq, result: r } as Observation;
    for (const l of listeners) l();
  };
  const busy = { current: false };
  view.seen(now);
  return {
    host,
    ending,
    call,
    say,
    view,
    ended,
    set,
    busy,
    join: () => view.join(busy),
    /** Ends the match and lets the view render it. */
    end(showing: boolean, r = WON) {
      set(4, r);
      busy.current = showing;
      view.seen(now);
    },
    async finish() {
      busy.current = false;
      view.changed();
      await Promise.resolve();
    },
    shown: () => ending.host.get().result,
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('the end of a match', () => {
  it('waits until the view has shown the last moves', async () => {
    const m = match();
    m.join();
    const heard = vi.fn();
    m.ending.host.subscribe(heard);
    m.end(true);
    const during = m.ending.host.get();
    expect(during.result).toBeNull();
    expect(m.ending.host.get()).toBe(during);
    expect(m.host.get().result).toBe(WON);
    vi.advanceTimersByTime(HOLD_LIMITS.answer * 2);
    expect(m.shown()).toBeNull();
    expect(m.ended).not.toHaveBeenCalled();
    heard.mockClear();
    await m.finish();
    expect(heard).toHaveBeenCalledOnce();
    expect(m.ended).toHaveBeenCalledOnce();
    expect(m.shown()).toBe(WON);
  });

  it('tells the view at the moment the host shows the result', async () => {
    const quiet = match();
    quiet.end(true);
    expect(quiet.ended).toHaveBeenCalledOnce();

    const opened = match(WON);
    opened.join();
    expect(opened.ended).not.toHaveBeenCalled();

    const gave = match();
    gave.join();
    gave.end(true, { winners: [0], forfeit: 1 });
    expect(gave.ended).toHaveBeenCalledOnce();

    const endless = match();
    endless.join();
    endless.end(true);
    vi.advanceTimersByTime(HOLD_LIMITS.most - 1);
    expect(endless.ended).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(endless.shown()).toBe(WON);
    await endless.finish();
    expect(endless.ended).toHaveBeenCalledOnce();

    const back = match();
    back.join();
    back.end(true);
    back.set(3);
    back.view.seen(back.host.get());
    vi.advanceTimersByTime(HOLD_LIMITS.most);
    expect(back.ended).not.toHaveBeenCalled();
  });

  it('shows at once when nothing is being shown', () => {
    const quiet = match();
    quiet.end(true);
    expect(quiet.shown()).toBe(WON);

    const m = match();
    m.join();
    m.set(4, WON);
    expect(m.shown()).toBeNull();
    m.view.seen(m.host.get());
    expect(m.shown()).toBe(WON);
  });

  it('shows opened results and forfeits at once', () => {
    const opened = match(WON);
    opened.join();
    expect(opened.shown()).toBe(WON);

    const m = match();
    m.join();
    const gave = { winners: [0], forfeit: 1 };
    m.end(true, gave);
    expect(m.shown()).toBe(gave);
  });

  it('stops waiting for a silent or endless view', () => {
    const silent = match();
    silent.join();
    silent.set(4, WON);
    expect(silent.shown()).toBeNull();
    vi.advanceTimersByTime(HOLD_LIMITS.answer);
    expect(silent.shown()).toBe(WON);
    silent.say({ seq: 4, hold: true });
    expect(silent.shown()).toBe(WON);

    const m = match();
    m.join();
    m.end(true);
    vi.advanceTimersByTime(HOLD_LIMITS.most - 1);
    m.say({ seq: 4, hold: true });
    vi.advanceTimersByTime(1);
    expect(m.shown()).toBe(WON);
  });

  it('follows a hold from one part of the view to another', async () => {
    const m = match();
    const leave = m.join();
    m.end(true);
    const other = { current: true };
    leave();
    const done = m.view.join(other);
    await Promise.resolve();
    expect(m.shown()).toBeNull();
    done();
    await Promise.resolve();
    expect(m.shown()).toBe(WON);
  });

  it('waits again after a rewind and ignores stale answers', async () => {
    const m = match();
    m.join();
    m.end(true);
    m.set(3);
    m.view.seen(m.host.get());
    m.end(true);
    m.say({ seq: 2, hold: false });
    expect(m.shown()).toBeNull();
    m.set(5, WON);
    expect(m.ending.host.get()).toMatchObject({ seq: 5, result: null });
    await m.finish();
    expect(m.shown()).toBe(WON);
    expect(m.call(BRIDGE_NAMESPACE, 'move', {})).toBe('next');
  });
});
