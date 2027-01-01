// Help for step puzzles whose answers were found ahead of time, and for
// replaying the steps a player took.

export interface StoredAnswers<P extends object, T> {
  /** Pass to `stepPuzzle` as `read`. */
  read(text: string): P;
  /** Pass to `stepPuzzle` as `solve`. */
  solve(puzzle: P): T[] | null;
}

/**
 * `read` and `solve` for a `stepPuzzle` whose bank keeps each answer beside
 * its puzzle as `<puzzle>=<answer>`. The bot finds the answer in the bank, so
 * no search runs during play. Give `search` for uploaded puzzles that come
 * without an answer.
 */
export function storedAnswers<P extends object, T>(
  bank: string,
  o: {
    /** Reads the text before the `=`. Throw an Error saying what is expected. */
    read(text: string): P;
    /** Writes a puzzle exactly as the bank does, without its answer. */
    write(puzzle: P): string;
    /** Reads the text after the `=`. */
    answer(text: string, puzzle: P): T[];
    /** Whether these steps solve the puzzle. */
    solves(puzzle: P, steps: T[]): boolean;
    search?(puzzle: P): T[] | null;
  },
): StoredAnswers<P, T> {
  const known = new WeakMap<P, T[]>();
  const find = (p: P): T[] | null => {
    const key = `${o.write(p)}=`;
    const at = bank.startsWith(key) ? 0 : bank.indexOf(`\n${key}`) + 1;
    if (at > 0 || bank.startsWith(key)) {
      const end = bank.indexOf('\n', at);
      return o.answer(bank.slice(at + key.length, end < 0 ? undefined : end).trim(), p);
    }
    return o.search?.(p) ?? null;
  };
  return {
    read(text) {
      const cut = text.lastIndexOf('=');
      const p = o.read((cut < 0 ? text : text.slice(0, cut)).trim());
      const given = cut < 0 ? '' : text.slice(cut + 1).trim();
      const steps = given ? o.answer(given, p) : find(p);
      if (!steps?.length) throw new Error('No answer was found. Add one after =');
      if (given && !o.solves(p, steps)) throw new Error("The answer after = doesn't solve this");
      known.set(p, steps);
      return p;
    },
    solve: (p) => known.get(p) ?? find(p),
  };
}

/**
 * Replays steps from a starting position and remembers the latest run, so
 * checking one more step costs one step. `next` returns null for a step that
 * can't be taken. `key` tells puzzles apart.
 */
export function replaySteps<K, T, S>(
  key: (puzzle: K) => string,
  start: (puzzle: K) => S,
  next: (at: S, step: T, puzzle: K) => S | null,
): (puzzle: K, steps: readonly T[]) => S[] {
  let last = { id: '', steps: [] as T[], seen: [] as S[] };
  return (puzzle, steps) => {
    const id = key(puzzle);
    if (id !== last.id || !last.seen.length) last = { id, steps: [], seen: [start(puzzle)] };
    let k = 0;
    while (k < steps.length && k < last.steps.length && steps[k] === last.steps[k]) k++;
    last.steps.length = k;
    last.seen.length = k + 1;
    for (; k < steps.length; k++) {
      const s = next(last.seen[k], steps[k], puzzle);
      if (s === null) break;
      last.steps.push(steps[k]);
      last.seen.push(s);
    }
    return last.seen.slice();
  };
}

/**
 * The steps after a hint, for puzzles where many orders reach the same
 * position. Goes back only as far as a position on the solution, then
 * forward through the next step that matters. `same` names a position and
 * `matters` picks the steps worth showing, such as pushes.
 */
export function rejoin<T, S>(
  s: { steps: readonly T[]; solution: readonly T[] },
  replay: (steps: readonly T[]) => S[],
  same: (at: S) => string,
  matters: (before: S, after: S) => boolean = () => true,
): T[] {
  const mine = replay(s.steps);
  const best = replay(s.solution);
  const on = new Map<string, number>();
  best.forEach((at, i) => {
    on.set(same(at), i);
  });
  let k = mine.length - 1;
  while (k > 0 && !on.has(same(mine[k]))) k--;
  const from = on.get(same(mine[k])) ?? 0;
  let to = Math.min(from + 1, best.length - 1);
  while (to < best.length - 1 && !matters(best[to - 1], best[to])) to++;
  return [...s.steps.slice(0, k), ...s.solution.slice(from, to)];
}
