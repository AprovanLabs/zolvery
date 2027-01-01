/** What tapping cell `i` does while `from` is held: the moves it makes, or what is held next. */
export function pickCell<M extends { from?: number; to: number }>(
  moves: readonly M[],
  from: number | null,
  i: number,
): { hits: M[]; held: number | null } {
  const hits = from === null ? [] : moves.filter((m) => m.from === from && m.to === i);
  if (hits.length) return { hits, held: null };
  if (i !== from && moves.some((m) => m.from === i)) return { hits, held: i };
  return { hits: moves.filter((m) => m.from === undefined && m.to === i), held: null };
}
