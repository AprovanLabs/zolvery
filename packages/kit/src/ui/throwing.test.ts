import { afterEach, describe, expect, it, vi } from 'vitest';
import { padSender } from './padsend';
import { fieldId } from './playfield';
import { driftAt } from './throwing';

describe('throwing', () => {
  it('keeps a wavering aim within bounds', () => {
    for (let t = 0; t < 20; t += 0.1)
      for (const v of driftAt(t, 7)) expect(Math.abs(v)).toBeLessThanOrEqual(1);
    expect(driftAt(1, 1)).not.toEqual(driftAt(1.5, 1));
    expect(driftAt(1, 1)).not.toEqual(driftAt(1, 2));
  });
});

describe('pad sender', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('paces sends and joins those close together', () => {
    vi.useFakeTimers();
    vi.advanceTimersByTime(1000);
    let v = 1;
    const got: number[] = [];
    const out = padSender(
      () => [v],
      ([n]) => got.push(n),
    );
    out.send();
    v = 2;
    out.send();
    v = 3;
    out.send();
    expect(got).toEqual([1]);
    vi.advanceTimersByTime(40);
    expect(got).toEqual([1, 3]);
    v = 4;
    out.send(true);
    out.send(true);
    expect(got).toEqual([1, 3, 4]);
    out.reset();
    out.send(true);
    expect(got).toEqual([1, 3, 4, 4]);
    v = 5;
    out.send();
    out.stop();
    vi.advanceTimersByTime(100);
    expect(got).toHaveLength(4);
  });
});

describe('field pointers', () => {
  it('never numbers a pointer below zero', () => {
    const ids = [-(2 ** 31), -1525662976, -1, 0, 1, 2, 2 ** 31 - 1].map(fieldId);
    for (const id of ids) expect(id).toBeGreaterThanOrEqual(0);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
