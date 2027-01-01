import { createContext } from 'react';
import type { VoteSheet } from 'zolvery/platform';

/** Takes the votes of a ballot being tried out, in place of the server. */
export const Rehearsed = createContext<((id: string, value: number) => VoteSheet) | null>(null);
