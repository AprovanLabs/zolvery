// Plays a yard as a step puzzle.
import { rejoin, replaySteps, storedAnswers } from 'zolvery';
import {
  begin,
  keyOf,
  type Pos,
  type Room,
  readWay,
  readYard,
  room,
  solve,
  spell,
  step,
  won,
  type Yard,
} from './yard';

/** Enough steps for any amount of wandering. */
export const MOST = 600;

type Played = Yard & { steps: number[] };

/** Every position along the steps, up to the first that can't be taken. */
export const replay = replaySteps<Yard, number, Pos>(
  spell,
  (y) => begin(room(y)),
  (p, d, y) => {
    const r = room(y);
    return Number.isInteger(d) && d >= 0 && d < 4 && !won(r, p) ? step(r, p, d) : null;
  },
);

export const now = (y: Yard, steps: readonly number[]) => {
  const all = replay(y, steps);
  return all[all.length - 1];
};

export const done = (s: Played) => won(room(s), now(s, s.steps));

export function problem(s: Played, d: number): string {
  if (!Number.isInteger(d) || d < 0 || d > 3) return 'Move up, right, down, or left';
  if (s.steps.length >= MOST) return 'That is a lot of steps. Undo a few or start over';
  const r = room(s);
  const p = now(s, s.steps);
  if (won(r, p)) return 'Every target is covered';
  return step(r, p, d) ? '' : 'Something is in the way';
}

export const answers = (bank: string) =>
  storedAnswers<Yard, number>(bank, {
    read: readYard,
    write: spell,
    answer: readWay,
    solves: (y, steps) => {
      const all = replay(y, steps);
      return (
        steps.length <= MOST && all.length === steps.length + 1 && won(room(y), all[all.length - 1])
      );
    },
    search: (y) => solve(room(y), undefined, 600).way,
  });

/** Whether anything besides the walkers changed. */
export const shifted = (r: Room, a: Pos, b: Pos) =>
  a.floor !== b.floor ||
  a.lever !== b.lever ||
  a.at.some((c, i) => i >= r.walkers && c !== b.at[i]);

export function help(s: Played & { solution: number[] }): number[] {
  const r = room(s);
  const out = rejoin(
    s,
    (steps) => replay(s, steps),
    (p) => keyOf(r, p),
    (a, b) => shifted(r, a, b),
  );
  return out.length > MOST ? s.solution.slice(0, 1) : out;
}

/** Steps that walk to `to` without disturbing anything, or null. */
export function stroll(r: Room, p: Pos, to: number): number[] | null {
  if (r.walkers !== 1 || p.at[0] === to) return null;
  const seen = new Map<number, number[]>([[p.at[0], []]]);
  const queue = [p];
  for (let i = 0; i < queue.length; i++) {
    const at = queue[i];
    for (let d = 0; d < 4; d++) {
      const q = step(r, at, d);
      if (!q || seen.has(q.at[0]) || shifted(r, at, q)) continue;
      const way = [...seen.get(at.at[0])!, d];
      if (q.at[0] === to) return way;
      seen.set(q.at[0], way);
      queue.push(q);
    }
  }
  return null;
}
