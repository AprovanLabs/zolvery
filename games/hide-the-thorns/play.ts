// Plays a sheet as a step puzzle.
import { rejoin, replaySteps, sharedSteps, storedAnswers } from 'zolvery';
import {
  canFold,
  type Fold,
  type Folded,
  flat,
  fold,
  likeness,
  type Paper,
  readFold,
  readPaper,
  search,
  solved,
  tally,
  writePaper,
} from './paper';

type Played = Paper & { steps: Fold[] };

/** Flowers must stay in view the whole way, so covering one ends the line. */
export function stuck(p: Paper, s: Folded): boolean {
  const t = tally(p, s);
  return t.showing < t.flowers;
}

export const replay = replaySteps<Paper, Fold, Folded>(writePaper, flat, (s, f, p) => {
  const t = readFold(f);
  return canFold(s, t) && !solved(p, s) && !stuck(p, s) ? fold(s, t) : null;
});

export const now = (p: Paper, steps: readonly Fold[]) => {
  const all = replay(p, steps);
  return all[all.length - 1];
};

export const done = (s: Played) => solved(s, now(s, s.steps));

export function problem(s: Played, f: Fold): string {
  const t = readFold(f);
  if (!t) return 'Choose a fold';
  const at = now(s, s.steps);
  if (solved(s, at)) return 'Every thorn is hidden';
  if (stuck(s, at)) return 'A flower is covered. Undo that fold';
  if (s.steps.length >= s.folds) return 'No folds left. Undo one';
  return canFold(at, t) ? '' : 'There is no crease there';
}

export const readWay = (text: string): Fold[] => text.match(/.{1,2}/g) ?? [];

export const answers = (bank: string) =>
  storedAnswers<Paper, Fold>(bank, {
    read: readPaper,
    write: writePaper,
    answer: readWay,
    solves: (p, steps) =>
      steps.length <= p.folds &&
      replay(p, steps).length === steps.length + 1 &&
      done({ ...p, steps }),
    search: (p) => search(p, { limit: 400 }).found[0] ?? null,
  });

/** The next fold toward an answer, keeping the player's own way when it still leads to one. */
export function help(s: Played & { solution: Fold[] }): Fold[] {
  const n = s.steps.length;
  const left = s.folds - n;
  if (n && left > 0 && left <= 2 && sharedSteps(s.steps, s.solution) < n) {
    const { found } = search(s, { start: now(s, s.steps), depth: left, limit: 300 });
    if (found.length) return [...s.steps, found[0][0]];
  }
  const out = rejoin(
    s,
    (steps) => replay(s, steps),
    (at) => likeness(s, at),
  );
  const same = likeness(s, now(s, out)) === likeness(s, now(s, s.solution.slice(0, out.length)));
  return same ? out : s.solution.slice(0, sharedSteps(s.steps, s.solution) + 1);
}
