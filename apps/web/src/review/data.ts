import type { GameSummary, SetUnlisted, Submission } from 'zolvery/platform';
import { api, shared } from '../app/api';

/** Private games the signed-in player made or was invited to, for the home page. */
export const sharedGames = shared(() => api<GameSummary[]>('/shared').catch(() => []), 3000);

/** The latest submission of each of the maker's games. */
export const reviews = shared(() =>
  api<Record<string, Submission>>('/maker/reviews').catch(() => ({}) as Record<string, Submission>),
);

/** Takes a game out of the catalog or puts it back, as a moderator. */
export async function setUnlisted(slug: string, on: boolean) {
  const body: SetUnlisted = { on };
  await api(`/games/${encodeURIComponent(slug)}/unlisted`, body);
}

export const makerPath = (id: string) => `/maker/games/${encodeURIComponent(id)}`;
export const editorPath = (id: string) => `/make/${encodeURIComponent(id)}`;
