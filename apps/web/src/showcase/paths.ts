import { CHALLENGES, readEntryLink } from 'zolvery/platform';
import { playPath } from '../play/model';

export const entryApi = (link: string) => `/entries/${encodeURIComponent(link)}`;
export const challengePath = (slug: string, link: string) =>
  playPath(slug, CHALLENGES, { entry: link });
export const linkIn = (query: URLSearchParams) => {
  const link = query.get('entry');
  return readEntryLink(link) ? link : null;
};
