import { describe, expect, it } from 'vitest';
import { BACKLOG, dequeue, enqueue, pause, type Queue, settled } from './pace';

const busy = (q: Queue, count: number) => q.n < count || q.hold;

/** How long a queue takes to catch up. */
function catchUp(q: Queue, count: number) {
  let ms = 0;
  while (busy(q, count)) {
    ms += pause(q, count, 400);
    q = dequeue(q, count);
  }
  return { q, ms };
}

describe('paced plays', () => {
  it('shows a lone play at once', () => {
    const q = enqueue(settled(0, 3), 0, 4, () => false);
    expect(q).toEqual(settled(0, 4));
  });

  it('lands plays that arrive together one by one', () => {
    let q = enqueue(settled(0, 0), 0, 4, (i) => i === 0);
    expect(q.n).toBe(1);
    q = dequeue(q, 4);
    expect(q.n).toBe(2);
    expect(catchUp(q, 4)).toEqual({ q: settled(0, 4), ms: 1200 });
  });

  it('starts over with a new key', () => {
    expect(enqueue(settled(0, 30), 1, 3, () => false).n).toBe(1);
  });

  it('bounds the wait when plays keep arriving', () => {
    const most = catchUp(
      enqueue(settled(0, 0), 0, 80, () => false),
      80,
    ).ms;
    expect(most).toBeLessThan(5000);
    let q = enqueue(settled(0, 0), 0, 1, () => true);
    for (let count = 2; count <= 80; count++) q = enqueue(q, 0, count, () => false);
    expect(80 - dequeue(q, 80).n).toBeLessThan(BACKLOG);
    expect(catchUp(q, 80).ms).toBeLessThanOrEqual(most + 400);
  });
});
