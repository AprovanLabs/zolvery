// Stages one moment of a card game: a set deal and the moves that follow, filmed with `film()`.
import { type Shot, film } from './cards';

/** Splits "AS KH 2D" into cards. */
export const cards = (s: string): any[] => s.split(' ').filter(Boolean);

const DECK = [...'SHCD'].flatMap((s) => [...'A23456789TJQK'].map((r) => r + s));

/** The cards of a standard deck left over once `used` are dealt, in a fixed shuffle. */
export function rest(used: string[]) {
  if (new Set(used).size !== used.length) throw new Error('a card is dealt twice: ' + used.filter((c, i) => used.indexOf(c) !== i));
  const left = DECK.filter((c) => !used.includes(c));
  if (left.length + used.length !== 52) throw new Error('unknown card: ' + used.filter((c) => !DECK.includes(c)));
  return left.map((c, i) => [((i + 7) * 2654435761) % 4294967296, c] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
}

let made = 0;

/**
 * A shot of `moves` played from the state `deal` returns. The first `skip` moves happen before filming.
 */
export function scene(deal: (s: any) => any, moves: any[], o: Partial<Shot> & { skip?: number } = {}): Shot {
  const { skip = 0, ...more } = o;
  return {
    from: ++made, seeds: 1, max: moves.length,
    patch: (s: any) => structuredClone(deal(s)),
    choose: (_: any, __: number, i: number) => moves[i],
    rate: (e) => (e.i === skip ? [1, skip, moves.length - skip] : 0),
    ...more,
  };
}

/** Takes for every shot. */
export const takes = (cfg: any, shots: Record<string, Shot>) => {
  const shot = film(cfg);
  return Object.fromEntries(Object.entries(shots).map(([k, o]) => [k, shot(o)]));
};
