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
  /** What this call typically costs when its answer takes `output` tokens. */
  estimate?(request: ModelRequest, output: number): number;
  /**
   * Throws a `ModelError` when the outcome is known. Any other failure keeps
   * the whole reservation as spent.
   */
  complete(request: ModelRequest, signal: AbortSignal): Promise<ModelReply>;
}

export interface ModelFailure {
  /** The provider's own code for what went wrong, kept for logs. */
  reason?: string;
  /** Set when the same call may work later. `afterMs` is the least wait the provider asked for. */
  retry?: { afterMs?: number };
  /** Set when the provider refused what it was sent. */
  declined?: true;
}

/** A failed call whose cost is known. `message` is shown to the maker. */
export class ModelError extends Error {
  readonly reason?: string;
  readonly retry?: ModelFailure['retry'];
  readonly declined?: true;
  constructor(
    message: string,
    readonly cost: number | null = 0,
    { reason, retry, declined }: ModelFailure = {},
  ) {
    super(message);
    if (declined) this.declined = true;
    this.reason = reason;
    this.retry = retry;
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
 * `perToken` counts more bytes to a token for a closer bound.
 */
export function worstCase(price: Price, r: ModelRequest, perToken = 1): number {
  let bytes = Buffer.byteLength(r.system);
  for (const t of r.turns) bytes += 50 + Buffer.byteLength(t.text);
  return Math.ceil((1000 + bytes / perToken) * price.input + r.maxOutput * price.output);
}

/** What a call typically costs. Prose and code run to about 2.5 bytes a token or more. */
export const typicalCost = (price: Price, r: ModelRequest, output: number) =>
  worstCase(price, { ...r, maxOutput: Math.min(output, r.maxOutput) }, 2.5);

export const estimate = (p: ModelProvider, r: ModelRequest, output: number) =>
  p.estimate?.(r, output) ?? p.quote(r);
