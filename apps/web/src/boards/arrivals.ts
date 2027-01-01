// Shared entries this browser opened, so their authors' entries aren't dealt to it.
import { ARRIVALS_KEPT, readEntryLink } from 'zolvery/platform';
import { recall, remember } from '../app/memory';

const KEY = 'arrived';
interface Came {
  game: string;
  link: string;
}

function all(): Came[] {
  const kept = recall<unknown>(KEY);
  return Array.isArray(kept) ? kept.filter((c) => c && typeof c.game === 'string') : [];
}

export function keepArrival(game: string, link: string) {
  if (!readEntryLink(link)?.key) return;
  remember(KEY, [{ game, link }, ...all().filter((c) => c.link !== link)].slice(0, ARRIVALS_KEPT));
}

/** What a match of `game` sends along when it starts. */
export function arrivalsFor(game: string): { arrived?: string[] } {
  const arrived = all()
    .filter((c) => c.game === game)
    .map((c) => c.link);
  return arrived.length ? { arrived } : {};
}
