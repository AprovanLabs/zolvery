import { describe, expect, it } from 'vitest';
import type { Outcome } from '../api';
import { dayNumber, FASTEST_SOLVE, solved } from '../play/puzzle';
import { EditQueue } from './edits';

const tick = () => new Promise((r) => setTimeout(r, 0));

function rig(max = 3) {
  const sent: number[][] = [];
  const replies: ((o: Outcome) => void)[] = [];
  const q = new EditQueue<number>(
    (e) => {
      sent.push(e);
      return new Promise((r) => replies.push(r));
    },
    0,
    () => {},
    max,
  );
  return { q, sent, replies };
}

describe('edit queue', () => {
  it('batches edits made while one is in flight', async () => {
    const { q, sent, replies } = rig();
    q.add([1]);
    q.add([2, 3, 4, 5]);
    expect(sent).toEqual([[1]]);
    expect(q.pending(0)).toEqual([1, 2, 3, 4, 5]);
    replies[0]({ ok: true });
    await tick();
    expect(sent).toEqual([[1], [2, 3, 4]]);
    // Kept until the state that includes it is on screen.
    expect(q.pending(0)).toEqual([1, 2, 3, 4, 5]);
    expect(q.pending(1)).toEqual([2, 3, 4, 5]);
    q.seen(1);
    replies[1]({ ok: true });
    await tick();
    expect(sent[2]).toEqual([5]);
  });

  it('orders other moves among edits and drops what follows a refusal', async () => {
    const { q, sent, replies } = rig();
    let ran = 0;
    q.add([1]);
    q.add([2]);
    const other = q.after(async () => {
      ran++;
      return { ok: true };
    });
    q.add([3]);
    replies[0]({ ok: true });
    await tick();
    replies[1]({ ok: false, reason: 'No' });
    expect((await other).ok).toBe(false);
    expect(ran).toBe(0);
    expect(q.pending(1)).toEqual([]);
    expect(sent).toHaveLength(2);
    expect(await q.after(async () => ({ ok: true }))).toEqual({ ok: true });
  });
});

describe('puzzle helpers', () => {
  it('counts days', () => {
    for (const d of ['1970-01-01', '2000-02-29', '2026-12-30', '2100-03-01'])
      expect(dayNumber(d)).toBe(Date.parse(d) / 86400000);
  });
  it('labels and ranks solves', () => {
    expect(solved().label).toBe('Solved');
    expect(solved(2, 'Done').label).toBe('Done with 2 hints');
    const f = { daily: true, won: true } as any;
    expect(FASTEST_SOLVE.when!({ hints: 0 }, f)).toBe(true);
    expect(FASTEST_SOLVE.when!({ hints: 1 }, f)).toBe(false);
  });
});
