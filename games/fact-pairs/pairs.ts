// Rounds of Fact Pairs. Each round has a topic and five [left, right] pairs.

export const ROUNDS = 3;
export const SIZE = 5;
export const MISSES = 3;
export const MOST = ROUNDS * SIZE * 2;

export type Round = { title: string; sides: [string, string]; pairs: [string, string][] };

const text = (v: unknown) => typeof v === 'string' && v.length > 0 && v.length <= 60;
const two = (v: unknown) => Array.isArray(v) && v.length === 2 && v.every(text);

export function readRounds(v: unknown): Round[] {
  if (!Array.isArray(v) || v.length !== ROUNDS) throw new Error(`A game has ${ROUNDS} rounds`);
  for (const r of v as Round[]) {
    if (!r || !text(r.title) || !two(r.sides)) throw new Error('A round needs a title and sides');
    if (!Array.isArray(r.pairs) || r.pairs.length !== SIZE || !r.pairs.every(two))
      throw new Error(`A round has ${SIZE} pairs`);
    for (const k of [0, 1])
      if (new Set(r.pairs.map((p) => p[k])).size !== SIZE)
        throw new Error('Every item in a round must differ');
  }
  return v as Round[];
}

/** Points for matching an item after `missed` wrong tries with it. */
export const worth = (missed: number) => (missed ? 1 : 2);
