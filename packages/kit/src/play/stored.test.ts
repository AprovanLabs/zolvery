import { describe, expect, it } from 'vitest';
import { rejoin, replaySteps, storedAnswers } from './stored';

type P = { goal: number };
const replay = replaySteps<P, number, number>(
  (p) => String(p.goal),
  () => 0,
  (at, d) => (at + d < 0 ? null : at + d),
);

describe('storedAnswers', () => {
  const a = storedAnswers<P, number>('3=1,2\n5=5\n', {
    read: (t) => ({ goal: Number(t) }),
    write: (p) => String(p.goal),
    answer: (t) => t.split(',').map(Number),
    solves: (p, s) => s.reduce((x, y) => x + y, 0) === p.goal,
  });
  it('reads answers and finds them again', () => {
    expect(a.solve(a.read('3=1,2'))).toEqual([1, 2]);
    expect(a.solve({ goal: 5 })).toEqual([5]);
    expect(a.solve(a.read('5'))).toEqual([5]);
    expect(a.solve({ goal: 9 })).toBeNull();
    expect(() => a.read('3=1')).toThrow(/solve/);
    expect(() => a.read('9')).toThrow(/No answer/);
  });
});

describe('replaySteps', () => {
  it('replays and stops at a bad step', () => {
    const p = { goal: 4 };
    expect(replay(p, [1, 2])).toEqual([0, 1, 3]);
    expect(replay(p, [1, 3, -9, 1])).toEqual([0, 1, 4]);
    expect(replay(p, [])).toEqual([0]);
  });
  it('rejoins the solution', () => {
    const go = (steps: readonly number[]) => replay({ goal: 6 }, steps);
    const solution = [1, 1, 4];
    expect(rejoin({ steps: [2], solution }, go, String)).toEqual([2, 4]);
    expect(rejoin({ steps: [1, 2], solution }, go, String, (a, b) => b - a > 1)).toEqual([1, 1, 4]);
  });
});
