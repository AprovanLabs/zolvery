/**
 * - `conflict`: another transaction got in the way. Nothing was written.
 * - `limit`: a value, key, or transaction is too large.
 * - `unavailable`: the database can't be reached now. Nothing was written.
 * - `unknown`: the connection failed while committing, so the write may have happened.
 * - `constraint`: a unique, foreign key, check, or not-null rule refused the write.
 */
export type StoreErrorKind = 'conflict' | 'limit' | 'unavailable' | 'unknown' | 'constraint';

export class StoreError extends Error {
  readonly kind: StoreErrorKind;
  constructor(kind: StoreErrorKind, message: string, cause?: unknown) {
    super(message, { cause });
    this.name = 'StoreError';
    this.kind = kind;
  }
}

export const isStoreError = (e: unknown, ...kinds: StoreErrorKind[]): e is StoreError =>
  e instanceof StoreError && (!kinds.length || kinds.includes(e.kind));

/** True when trying again from the start is safe. */
export const retryable = (e: unknown) => isStoreError(e, 'conflict', 'unavailable');
