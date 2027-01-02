// The different games this player started today, while their plan limits them.
import {
  type Actor,
  allowance,
  countsGame,
  type GameDetail,
  type GamesToday,
  gamesUsedUp,
  hasAccount,
} from 'zolvery/platform';
import { ApiFailure, api } from '../app/api';
import { recall, remember } from '../app/memory';
import { usedUp } from '../app/sources';

const KEY = 'games.today';
const asking = new Map<string, Promise<void>>();

/** Visitors have no account to count against, so this device counts. */
function kept(day: string, most: number): GamesToday {
  const k = recall<GamesToday>(KEY);
  const played = k?.day === day && Array.isArray(k.played) ? k.played : [];
  return { day, played, most };
}

/** Today's count, or null without a limit. */
export async function gamesToday(actor: Actor, day: string): Promise<GamesToday | null> {
  const most = allowance(actor, 'dailyGames');
  if (most === null) return null;
  return hasAccount(actor) ? api<GamesToday>('/billing/games') : kept(day, most);
}

/** Counts a game about to start on this device. */
export function admitGame(game: GameDetail, actor: Actor, day: string): Promise<void> | null {
  if (!countsGame(actor, game)) return null;
  const most = allowance(actor, 'dailyGames')!;
  if (!hasAccount(actor)) {
    const { played } = kept(day, most);
    if (played.includes(game.slug)) return null;
    if (played.length >= most) return Promise.reject(usedUp(gamesUsedUp(most), 'dailyGames'));
    remember(KEY, { day, played: [...played, game.slug] });
    return null;
  }
  const key = `${actor.id} ${game.slug}`;
  let p = asking.get(key);
  if (!p) {
    p = api<GamesToday>(`/billing/games/${encodeURIComponent(game.slug)}`, {})
      .then(
        () => {},
        (e) => {
          if (e instanceof ApiFailure && e.code === 'games') throw usedUp(e.message, 'dailyGames');
          // A count that can't be taken never keeps anyone from playing.
        },
      )
      .finally(() => asking.delete(key));
    asking.set(key, p);
  }
  return p;
}
