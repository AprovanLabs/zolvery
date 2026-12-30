import type { GameSummary, Submission } from 'zolvery/platform';
import { api, shared } from '../app/api';

/** Private games the signed-in player can reach. */
export const sharedGames = shared(() => api<GameSummary[]>('/shared').catch(() => []), 3000);

/** The latest submission of each of the maker's games. */
export const reviews = shared(() =>
  api<Record<string, Submission>>('/maker/reviews').catch(() => ({}) as Record<string, Submission>),
);

export const makerPath = (id: string) => `/maker/games/${encodeURIComponent(id)}`;
export const editorPath = (id: string) => `/make/${encodeURIComponent(id)}`;
