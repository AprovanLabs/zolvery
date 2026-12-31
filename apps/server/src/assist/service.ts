import type { Suggestion } from 'zolvery/platform';
import { serviceKey } from '../core/app';

/** Finished AI suggestions, offered by the assist feature. */
export interface Suggestions {
  /** A copy of what the model wrote for `owner`, or null once it has expired. */
  get(owner: string, job: string): Promise<{ game: string; suggestion: Suggestion } | null>;
}
export const SUGGESTIONS = serviceKey<Suggestions>('suggestions');
