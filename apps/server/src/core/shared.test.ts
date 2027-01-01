import { describe, expect, it, vi } from 'vitest';
import * as seq from './seq';
import { cache, listeners } from './shared';
import { openStore } from './store';

describe('seq', () => {
  const xs = [1, 2, 3];
  const odd = async (x: number) => x % 2 === 1;
  it('runs callbacks one at a time, in order', async () => {
    let busy = 0;
    const out = await seq.map(xs, async (x, i) => {
      expect(busy++).toBe(0);
      await Promise.resolve();
      busy--;
      return x + i;
    });
    expect(out).toEqual([1, 3, 5]);
  });
  it('matches the array methods', async () => {
    expect(await seq.filter(xs, odd)).toEqual([1, 3]);
    expect(await seq.flatMap(xs, async (x) => (x > 2 ? x : [x, x]))).toEqual([1, 1, 2, 2, 3]);
    expect(await seq.find(xs, async (x) => x > 1)).toBe(2);
    expect(await seq.findIndex(xs, async () => false)).toBe(-1);
    expect(await seq.some(xs, odd)).toBe(true);
    expect(await seq.every(xs, odd)).toBe(false);
    expect(await seq.reduce(xs, async (a, x) => a + x, 0)).toBe(6);
    expect(await seq.from({ length: 2 }, async (_, i) => i)).toEqual([0, 1]);
    const seen: number[] = [];
    await seq.forEach(new Set(xs), async (x) => seen.push(x));
    expect(seen).toEqual(xs);
  });
  it('logs failures of background work', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    seq.background(async () => {
      throw new Error('no');
    })();
    await vi.waitFor(() => expect(log).toHaveBeenCalled());
    log.mockRestore();
  });
});

describe('listeners', () => {
  it('waits for each and carries on after a failure', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const l = listeners<[number]>();
    const heard: number[] = [];
    l.add(async () => {
      throw new Error('no');
    });
    const stop = l.add(async (n) => {
      await Promise.resolve();
      heard.push(n);
    });
    await l.tell(1);
    stop();
    await l.tell(2);
    expect(heard).toEqual([1]);
    expect(l.size).toBe(1);
    log.mockRestore();
  });
  it('waits for the commit of a surrounding transaction', async () => {
    const store = openStore(':memory:');
    const l = listeners<[number]>({ after: store });
    const heard: number[] = [];
    l.add((n) => heard.push(n));
    await store.tx(async () => {
      await l.tell(1);
      expect(heard).toEqual([]);
    });
    await store
      .tx(async () => {
        await l.tell(2);
        throw new Error('no');
      })
      .catch(() => {});
    await l.tell(3);
    expect(heard).toEqual([1, 3]);
    await store.close();
  });
  it('stops at the first failure when strict', async () => {
    const l = listeners<[]>({ strict: true });
    const next = vi.fn();
    l.add(() => {
      throw new Error('no');
    });
    l.add(next);
    await expect(l.tell()).rejects.toThrow('no');
    expect(next).not.toHaveBeenCalled();
  });
});

it('cache drops the value unused longest', () => {
  const c = cache<string, number>(2);
  c.set('a', 1);
  c.set('b', 2);
  c.get('a');
  c.set('c', 3);
  expect([c.get('a'), c.get('b'), c.get('c'), c.size]).toEqual([1, undefined, 3, 2]);
});
