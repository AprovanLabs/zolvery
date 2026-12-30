// Rules and solver for Wider Tower. Each peg lists its discs from the bottom up.
// A move is one number, from * 3 + to.

export type Pegs = number[][];

/** A disc this wide can't move again. */
export const WIDEST = 9;
export const MOVES = [1, 2, 3, 5, 6, 7];

export const fromOf = (m: number) => Math.floor(m / 3);
export const toOf = (m: number) => m % 3;
export const top = (peg: number[]) => (peg.length ? peg[peg.length - 1] : 0);

/** Why a move can't be made, or '' when it can. */
export function problem(pegs: Pegs, m: unknown): string {
  if (typeof m !== 'number' || !MOVES.includes(m)) return 'Pick two different pegs';
  const d = top(pegs[fromOf(m)]);
  const under = top(pegs[toOf(m)]);
  if (!d) return 'That peg is empty';
  if (d >= WIDEST) return `A ${WIDEST} is too wide to move`;
  if (under && d >= under) return `A ${d} can't go on a ${under}. Find a wider disc`;
  return '';
}

export const legal = (pegs: Pegs) => MOVES.filter((m) => !problem(pegs, m));

export function shift(pegs: Pegs, m: number): Pegs {
  const next = pegs.map((p) => p.slice());
  next[toOf(m)].push(next[fromOf(m)].pop()! + 1);
  return next;
}

export const replay = (start: Pegs, path: number[]) => path.reduce(shift, start);

export const gathered = (pegs: Pegs, goal: number) => pegs.every((p, i) => i === goal || !p.length);

/** True when a disc off the goal has grown too wide to ever get there. */
export const stranded = (pegs: Pegs, goal: number) =>
  pegs.some((p, i) => i !== goal && p[0] >= WIDEST);

const key = (pegs: Pegs) => pegs.map((p) => p.join('')).join('/');

/**
 * The shortest way home, or null when there is none within `limit` positions.
 * `cut` says the search gave up early.
 */
export function solve(
  pegs: Pegs,
  goal: number,
  limit = 20000,
): { path: number[] | null; cut: boolean } {
  if (gathered(pegs, goal)) return { path: [], cut: false };
  const queue: Pegs[] = [pegs];
  const back: number[] = [-1];
  const via: number[] = [0];
  const seen = new Set([key(pegs)]);
  for (let i = 0; i < queue.length; i++) {
    const at = queue[i];
    for (const m of MOVES) {
      const a = fromOf(m);
      const b = toOf(m);
      const d = top(at[a]);
      const under = top(at[b]);
      if (!d || d >= WIDEST || (under && d >= under)) continue;
      if (d + 1 === WIDEST && b !== goal) continue;
      const next = shift(at, m);
      if (gathered(next, goal)) {
        const path = [m];
        for (let j = i; j > 0; j = back[j]) path.push(via[j]);
        return { path: path.reverse(), cut: false };
      }
      const k = key(next);
      if (seen.has(k)) continue;
      if (queue.length >= limit) return { path: null, cut: true };
      seen.add(k);
      queue.push(next);
      back.push(i);
      via.push(m);
    }
  }
  return { path: null, cut: false };
}

/** Positions a hint may look at before falling back on the known solution. */
const HINT_LIMIT = 500;

/**
 * The path after one helpful step: the next move toward home, taking back
 * moves first when this line leads nowhere.
 */
export function help(start: Pegs, goal: number, path: number[], known: number[]): number[] {
  const line = new Map<string, number>();
  let at = start;
  for (let i = 0; i < known.length; i++) {
    line.set(key(at), i);
    at = shift(at, known[i]);
  }
  const trail: Pegs[] = [start];
  for (const m of path) trail.push(shift(trail[trail.length - 1], m));

  const now = trail[path.length];
  const on = line.get(key(now));
  if (on !== undefined) return [...path, known[on]];
  const found = stranded(now, goal) ? null : solve(now, goal, HINT_LIMIT).path;
  if (found) return [...path, found[0]];
  for (let i = path.length - 1; ; i--) {
    const j = line.get(key(trail[i]));
    if (j !== undefined) return [...path.slice(0, i), known[j]];
  }
}

/** True when no way home is left, as far as a short search can prove. */
export function deadEnd(pegs: Pegs, goal: number) {
  if (stranded(pegs, goal)) return true;
  const r = solve(pegs, goal, 3000);
  return !r.path && !r.cut;
}
