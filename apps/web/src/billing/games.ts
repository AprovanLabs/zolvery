// The different games this player started today, while their plan limits them.
import {
  type Actor,
  type AllowanceUsage,
  allowance,
  countsGame,
  type GameDetail,
  hasAccount,
  usedUpWords,
} from 'zolvery/platform';
import { ApiFailure, api } from '../app/api';
import { noteUsage, renewEntitlements } from '../app/entitlements';
import { recall, remember } from '../app/memory';
import { usedUp } from '../app/sources';

const KEY = 'games.today';
const asking = new Map<string, Promise<void>>();

/** Visitors have no account to count against, so this device counts. */
function kept(day: string): string[] {
  const k = recall<{ day: string; played: string[] }>(KEY);
  return k?.day === day && Array.isArray(k.played) ? k.played : [];
}

/** Today's count, or null without a limit. */
export async function gamesToday(actor: Actor, day: string): Promise<AllowanceUsage | null> {
  const most = allowance(actor, 'games.daily');
  if (most === null) return null;
  if (hasAccount(actor)) return (await renewEntitlements())?.usage['games.daily'] ?? null;
  const items = kept(day);
  return { used: items.length, most, items };
}

/** Counts a game about to start on this device. */
export function admitGame(game: GameDetail, actor: Actor, day: string): Promise<void> | null {
  if (!countsGame(actor, game)) return null;
  const most = allowance(actor, 'games.daily')!;
  if (!hasAccount(actor)) {
    const played = kept(day);
    if (played.includes(game.slug)) return null;
    if (played.length >= most)
      return Promise.reject(usedUp(usedUpWords('games.daily', most), 'games.daily'));
    remember(KEY, { day, played: [...played, game.slug] });
    return null;
  }
  const key = `${actor.id} ${game.slug}`;
  let p = asking.get(key);
  if (!p) {
    p = api<AllowanceUsage>(`/entitlements/games/${encodeURIComponent(game.slug)}`, {})
      .then(
        (u) => noteUsage('games.daily', u),
        (e) => {
          if (e instanceof ApiFailure && e.entitlement) throw usedUp(e.message, e.entitlement);
          // A count that can't be taken never keeps anyone from playing.
        },
      )
      .finally(() => asking.delete(key));
    asking.set(key, p);
  }
  return p;
}
