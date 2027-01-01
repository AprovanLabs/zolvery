// Finds out which kinds of match a board's `when` admits, before any is played.
import type { BoardDef, Finish } from '../api';
import { matchKinds, normalizeManifest, seatsFit } from './manifest';
import type { Manifest, MatchKind } from './protocol';

/** Calls of `when` allowed per game. Past this, boards count as reachable. */
const PROBES = 400;

type Shape = { seats: number; humans: number; daily: boolean };

function shapes(m: Manifest, kind: MatchKind): Shape[] {
  const { min, max } = m.seats;
  const out: Shape[] = [];
  const range = (from: number, to: number, humans: (n: number) => number) => {
    for (let n = from; n <= to; n++)
      if (!m.teams || seatsFit(m, n))
        out.push({ seats: n, humans: humans(n), daily: kind === 'daily' });
  };
  if (kind === 'daily') {
    if (m.daily?.optional) range(1, 1, () => 1);
    else {
      range(min, m.hasBot ? max : min, () => 1);
      if (!m.hasBot) range(min + 1, max, (n) => n);
    }
  } else if (kind === 'solo') range(min, m.hasBot ? max : min, () => 1);
  else range(Math.max(2, min), max, (n) => n);
  return out;
}

/** Adds `only` to each board whose `when` rules out some kinds of match. */
export function reach(m: Manifest, defs: Record<string, BoardDef> = {}): Manifest {
  const kinds = matchKinds(m);
  let left = PROBES;
  let unsure = false;
  const unknown = (): never => {
    unsure = true;
    throw new Error('unknown');
  };
  // Anything known only once a match is played.
  const hidden: any = new Proxy(
    {},
    {
      get: unknown,
      has: unknown,
      set: unknown,
      ownKeys: unknown,
      getOwnPropertyDescriptor: unknown,
      getPrototypeOf: unknown,
      defineProperty: unknown,
      deleteProperty: unknown,
    },
  );

  const admits = (when: NonNullable<BoardDef['when']>, s: Shape, won: boolean) => {
    if (left-- <= 0) return true;
    unsure = false;
    const finish = { ...s, won, seat: 0 } as Finish;
    for (const key of ['settings', 'day', 'result', 'content', ...(s.humans > 1 ? ['seat'] : [])])
      Object.defineProperty(finish, key, { get: unknown, enumerable: true });
    try {
      return !!when(hidden, finish) || unsure;
    } catch {
      return true;
    }
  };

  const boards = m.boards.map((b) => {
    const when = defs[b.id]?.when;
    // Boards of an online-only game say so, as those limited by `when` do.
    const marked = (only: MatchKind[]) =>
      only.length === kinds.length && !m.onlineOnly ? b : { ...b, only };
    if (typeof when !== 'function') return marked(kinds);
    return marked(
      kinds.filter((k) =>
        shapes(m, k).some((s) => admits(when, s, true) || admits(when, s, false)),
      ),
    );
  });
  return normalizeManifest({ ...m, boards });
}
