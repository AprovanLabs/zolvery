// Whether a game view alone says whose turn it is. The host decides.

/**
 * `turns` folds whose turn it is into the view's status line. `opening` does
 * so before the first move of a game begun ahead of an invitation, and
 * `inviting` while the other seat waits for someone to accept it.
 */
export type Whose = 'turns' | 'opening' | 'inviting';

/** The input that carries `Whose`. It travels with the match. */
export const WHOSE = 'whose';

/** Adds to a frame's inputs that its view alone says whose turn it is. */
export const withWhose = (inputs: Record<string, unknown>, whose: Whose | null | undefined) =>
  whose ? { ...inputs, [WHOSE]: whose } : inputs;

export const readWhose = (v: unknown): Whose | null =>
  v === 'turns' || v === 'opening' || v === 'inviting' ? v : null;
