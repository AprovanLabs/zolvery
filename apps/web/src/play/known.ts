// Which games this player already knows the rules of. Kept on the device, so it
// works the same for guests, accounts, and offline play.
import type { GameDetail } from 'zolvery/platform';
import { host } from '../app/host';
import { recall, recentGames, remember } from '../app/memory';
import type { HostSource, OpenRequest } from '../app/sources';
import { blocks } from './markdown';

const KEY = 'known';
const MOST = 500;
/** Stands for every game, so browser tests of other things start as a returning player. */
const ALL = 'all';

type Known = Pick<GameDetail, 'slug' | 'guide' | 'formerly'>;

/** Whether the author wrote any rules to show. */
export const hasRules = ({ guide }: Pick<GameDetail, 'guide'>) =>
  !!guide?.trim() && blocks(guide).length > 0;

// Holds what was learned here when storage is unavailable.
let held: string[] | null = null;

function known(): string[] | typeof ALL {
  const kept = recall<unknown>(KEY);
  if (kept === ALL) return ALL;
  if (Array.isArray(kept)) return kept.filter((s): s is string => typeof s === 'string');
  // Games played before this list existed count as known.
  if (!held) {
    held = recentGames();
    remember(KEY, held);
  }
  return held;
}

const names = ({ slug, formerly }: Known) => [slug, ...(formerly ?? [])];

/** Whether the rules should open by themselves before this player starts the game. */
export function isNewcomer(game: Known): boolean {
  // A chat app leads the player through its own steps around the page.
  if (host.chat || !hasRules(game)) return false;
  const all = known();
  return all !== ALL && !names(game).some((s) => all.includes(s));
}

/** Remembers that this player knows the game. */
export function learn(game: Known) {
  const all = known();
  if (all === ALL || all.includes(game.slug)) return;
  held = [game.slug, ...all].slice(0, MOST);
  remember(KEY, held);
}

/** Whether to show the rules before `source` opens a match. */
export async function needsRules(
  source: HostSource,
  game: GameDetail,
  request: Pick<OpenRequest, 'fresh' | 'query'>,
): Promise<boolean> {
  if (!isNewcomer(game)) return false;
  // A failure is left for `open` to report.
  const next = await (source.ahead?.(game, request) ?? Promise.resolve('new')).catch(
    () => 'closed',
  );
  if (next === 'begun') learn(game);
  return next === 'new' && isNewcomer(game);
}
