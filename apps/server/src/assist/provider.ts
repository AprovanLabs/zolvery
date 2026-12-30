// The model behind AI help and generated dailies. Any implementation must bound what one call costs.

export interface Turn {
  role: 'user' | 'assistant';
  text: string;
}

import type { Effort } from 'zolvery/platform';

export type { Effort };

export interface ModelRequest {
  system: string;
  turns: Turn[];
  /** Most tokens the answer may use, reasoning included. */
  maxOutput: number;
  /** How hard the model thinks. Defaults to `low`. */
  effort?: Effort;
  /** An answer a stand-in model gives in development. Real models never see it. */
  sample?: string;
}

export interface ModelReply {
  text: string;
  /** What the call cost in micro-dollars, or null when unknown. */
  cost: number | null;
  /** True when the answer hit `maxOutput`. */
  truncated: boolean;
}

export interface ModelProvider {
  /** Shown to moderators. */
  readonly model: string;
  /** The most this call can cost, in micro-dollars. Reserved before `complete`. */
  quote(request: ModelRequest): number;
  /**
   * Throws a `ModelError` when the outcome is known. Any other failure keeps
   * the whole reservation as spent.
   */
  complete(request: ModelRequest, signal: AbortSignal): Promise<ModelReply>;
}

/** A failed call whose cost is known. `message` is shown to the maker. */
export class ModelError extends Error {
  constructor(
    message: string,
    readonly cost: number | null = 0,
  ) {
    super(message);
  }
}

export const MICROS = 1_000_000;

/** Dollars per million tokens, which equals micro-dollars per token. */
export interface Price {
  input: number;
  output: number;
}

/**
 * An upper bound on a call's cost. A token covers at least one byte, so the
 * byte count bounds the input, with room for the provider's own framing.
 */
export function worstCase(price: Price, r: ModelRequest): number {
  let bytes = 1000 + Buffer.byteLength(r.system);
  for (const t of r.turns) bytes += 50 + Buffer.byteLength(t.text);
  return Math.ceil(bytes * price.input + r.maxOutput * price.output);
}
