import { createContext, useContext } from 'react';
import type { Observation } from '../api';

export const MatchContext = createContext<Observation | null>(null);

/** The current match, for kit components and deeply nested game components. */
export function useMatch(): Observation {
  const match = useContext(MatchContext);
  if (!match) throw new Error('useMatch works only inside a game view');
  return match;
}
