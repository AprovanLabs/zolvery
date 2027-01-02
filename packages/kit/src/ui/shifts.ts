// Works out what happened on a board from what stood where before and after.

/** What one place on a board holds. */
export interface Held {
  /** Pieces of one kind look alike and can stand in for each other. */
  kind: string;
  /** Pieces of one side belong to the same player. */
  side: string;
  count: number;
  x: number;
  y: number;
}

export interface Shift {
  /** Places passed through, from start to end. */
  path: number[];
  /** Index of an earlier shift this one waits for, or -1. */
  after: number;
}

export interface Shifts {
  moves: Shift[];
  /** Places whose piece was taken, each with the move that took it or -1. */
  taken: { at: number; by: number }[];
  /** Places where a piece appeared. */
  placed: number[];
  /** Places where a piece turned into another. */
  turned: number[];
}

/** More changes than this at once is a new board, not a move. */
const MOST = 14;

const none = (): Shifts => ({ moves: [], taken: [], placed: [], turned: [] });

type Board = readonly (Held | null | undefined)[];

/**
 * Moves that follow the given paths. A piece knocked off its place goes
 * wherever a piece like it turned up, and whatever else left was taken.
 * Null when the paths don't fit the change. With `together` every path is
 * travelled at once, so pieces may trade places.
 */
export function follow(
  before: Board,
  after: Board,
  paths: readonly (readonly number[])[],
  together = false,
): Shifts | null {
  const out = none();
  const left = Array.from(after, (_, i) => before[i]?.count ?? 0);
  const kinds = Array.from(after, (_, i) => before[i]?.kind);
  const arrived = new Map<number, number>();
  const fits = (i: number) => Number.isInteger(i) && i >= 0 && i < after.length;
  for (const raw of paths) {
    let path = raw.filter(fits);
    if (path.length < 2) continue;
    const to = path[path.length - 1];
    // A piece already shown partway along its path goes on from there.
    if (!before[path[0]] && !arrived.has(path[0])) {
      const k = path.findIndex((i, j) => j > 0 && j < path.length - 1 && before[i]);
      const goal = after[to];
      const partway = k > 0 ? before[path[k]] : null;
      if (partway && goal && (partway.kind === goal.kind || partway.side === goal.side))
        path = path.slice(k);
    }
    const from = path[0];
    const by = out.moves.length;
    const prior = arrived.get(from);
    const knocked = out.taken.findIndex((t) => t.at === from);
    let wait = -1;
    if (knocked >= 0) {
      wait = out.taken[knocked].by;
      out.taken.splice(knocked, 1);
    } else {
      if (left[from] <= 0) continue;
      if (prior !== undefined) wait = prior;
      // What follows a chained move, such as a capture it caused, follows it too.
      else if (by > 0 && out.moves[by - 1].after >= 0 && from !== out.moves[0].path[0])
        wait = out.moves[by - 1].after;
      left[from]--;
    }
    const kind = knocked >= 0 ? before[from]?.kind : kinds[from];
    for (let j = 1; j < path.length; j++) {
      const at = path[j];
      const there = before[at];
      if (
        !together &&
        there &&
        there.kind !== kind &&
        kinds[at] === there.kind &&
        left[at] > 0 &&
        after[at]?.kind !== there.kind &&
        (at === to || !after[at])
      ) {
        out.taken.push({ at, by });
        left[at] = 0;
      }
    }
    kinds[to] = kind;
    left[to]++;
    arrived.set(to, by);
    out.moves.push({ path, after: wait });
  }
  if (!out.moves.length) return null;
  // Paths left over from an earlier move explain nothing.
  const n = (h: Held | null | undefined) => h?.count ?? 0;
  const explains = out.moves.some(({ path }) => {
    const [a, b] = [path[0], path[path.length - 1]];
    return (
      a === b ||
      n(after[a]) < n(before[a]) ||
      n(after[b]) > n(before[b]) ||
      after[a]?.kind !== before[a]?.kind ||
      after[b]?.kind !== before[b]?.kind
    );
  });
  if (!explains) return null;
  for (let at = 0; at < after.length; at++) {
    const h = before[at];
    if (!h || left[at] <= 0) continue;
    const now = after[at];
    if (!now || (now.kind !== h.kind && kinds[at] === h.kind) || now.count < left[at])
      out.taken.push({ at, by: 0 });
  }
  // Knocked-off pieces that turned up somewhere else.
  out.taken = out.taken.filter(({ at, by }) => {
    const kind = before[at]!.kind;
    for (let to = 0; to < after.length; to++) {
      const now = after[to];
      if (to === at || !now || now.kind !== kind) continue;
      const have = kinds[to] === kind ? left[to] : 0;
      if (now.count <= have) continue;
      kinds[to] = kind;
      left[to] = have + 1;
      out.moves.push({ path: [at, to], after: by });
      return false;
    }
    return true;
  });
  return out;
}

/** Guesses the moves between two boards. */
export function infer(before: Board, after: Board, travels = true): Shifts {
  const out = none();
  const lost: number[] = [];
  const gained: number[] = [];
  let changed = 0;
  for (let i = 0; i < after.length; i++) {
    const a = before[i];
    const b = after[i];
    if (a && b && a.kind === b.kind) {
      if (a.count === b.count) continue;
      changed++;
      for (let k = b.count; k < a.count && k < b.count + 4; k++) lost.push(i);
      for (let k = a.count; k < b.count && k < a.count + 4; k++) gained.push(i);
      continue;
    }
    if (!a && !b) continue;
    changed++;
    if (a) lost.push(i);
    if (b) gained.push(i);
  }
  if (!changed || changed > MOST) return out;

  const pair = (fits: (a: Held, b: Held) => boolean) => {
    const options: [number, number, number][] = [];
    for (const from of new Set(lost))
      for (const to of new Set(gained)) {
        const a = before[from]!;
        const b = after[to]!;
        if (from !== to && fits(a, b)) options.push([Math.hypot(a.x - b.x, a.y - b.y), from, to]);
      }
    options.sort((p, q) => p[0] - q[0]);
    for (const [, from, to] of options) {
      const l = lost.indexOf(from);
      const g = gained.indexOf(to);
      if (l < 0 || g < 0) continue;
      lost.splice(l, 1);
      gained.splice(g, 1);
      out.moves.push({ path: [from, to], after: -1 });
    }
  };
  if (travels) {
    pair((a, b) => a.kind === b.kind);
    // A piece that changed on the way, as when it is crowned.
    if (lost.length && gained.length && out.moves.length < 2)
      pair((a, b) => a.side === b.side && a.side !== '');
  }

  const into = new Map(out.moves.map((m, k) => [m.path[1], k]));
  for (const at of new Set(lost)) {
    const swapped = gained.indexOf(at);
    if (swapped >= 0) {
      gained.splice(swapped, 1);
      out.turned.push(at);
    } else out.taken.push({ at, by: into.get(at) ?? (out.moves.length ? 0 : -1) });
  }
  out.placed = [...new Set(gained)];
  return out;
}
