// What the views of one board share.
import { createContext, useEffect, useRef } from 'react';
import type { GameDetail, VoteSheet } from 'zolvery/platform';
import { counts, matchKinds, type VoteManifest } from 'zolvery/runtime';

/** Takes the votes of a ballot being tried out, in place of the server. */
export const Rehearsed = createContext<((id: string, value: number) => VoteSheet) | null>(null);

// Every view of one board on a page follows the others' changes.
const listeners = new Set<(path: string, from: object) => void>();
export const announce = (path: string, from: object) => {
  for (const l of listeners) l(path, from);
};
export function useChanges(path: string, self: object, onChange: () => void) {
  const latest = useRef(onChange);
  latest.current = onChange;
  useEffect(() => {
    const l = (p: string, from: object) => p === path && from !== self && latest.current();
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, [path, self]);
}

/** The mode in which a player can enter this board. */
export function modeFor({ manifest }: GameDetail, board: VoteManifest) {
  const kind = matchKinds(manifest).find((k) => counts(board, k));
  return kind === 'daily' ? 'daily' : kind === 'solo' ? 'ranked' : undefined;
}
