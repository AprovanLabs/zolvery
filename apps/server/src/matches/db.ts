// SQL pieces shared by matches and boards.

/**
 * One placeholder per value, for the inside of `IN (...)`. An empty list
 * matches nothing in `IN`, so leave out `NOT IN` when there are no values.
 */
export const marks = (values: readonly unknown[]) =>
  values.length ? values.map(() => '?').join(', ') : 'NULL';

/** Stands for no limit before `OFFSET`. */
export const UNLIMITED = Number.MAX_SAFE_INTEGER;

/** The least whole number not below `n`, kept within what an integer column holds. */
export const wholeAtLeast = (n: number) =>
  Math.max(-Number.MAX_SAFE_INTEGER, Math.min(Number.MAX_SAFE_INTEGER, Math.ceil(n)));
