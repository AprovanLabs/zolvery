import { createContext, useContext } from 'react';
import type { Observation } from '../api';
import type { Whose } from '../runtime/whose';

export const MatchContext = createContext<Observation | null>(null);

/** The current match, for kit components and deeply nested game components. */
export function useMatch(): Observation {
  const match = useContext(MatchContext);
  if (!match) throw new Error('useMatch works only inside a game view');
  return match;
}

/** Set when the view alone says whose turn it is. */
export const WhoseContext = createContext<Whose | null>(null);
