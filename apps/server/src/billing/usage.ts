// Counts what each player used of their daily allowances.
import {
  type Actor,
  type Allowance,
  allowance,
  type GamesToday,
  gamesUsedUp,
  hasAccount,
} from 'zolvery/platform';
import { platformDay } from 'zolvery/runtime';
import { HttpError } from '../core/http';
import type { Store } from '../core/store';

export const USAGE_SQL = `
CREATE TABLE billing_usage (
  player TEXT NOT NULL,
  kind TEXT NOT NULL,
  day TEXT NOT NULL,
  used INTEGER NOT NULL,
  PRIMARY KEY (player, kind)
);
`;

export function createUsage(store: Store, now = () => Date.now()) {
  return {
    async left(actor: Actor, kind: Allowance) {
      const most = allowance(actor, kind);
      if (most === null || !actor.id) return null;
      const row = await store.get<{ used: number }>(
        'SELECT used FROM billing_usage WHERE player = ? AND kind = ? AND day = ?',
        actor.id,
        kind,
        platformDay(now()),
      );
      return { left: Math.max(0, most - (row?.used ?? 0)), most };
    },
    async spend<T>(actor: Actor, kind: Allowance, work: () => Promise<T>, refusal: string) {
      const max = allowance(actor, kind);
      if (max === null || !actor.id) return work();
      const day = platformDay(now());
      const { changes } = await store.run(
        `INSERT INTO billing_usage (player, kind, day, used) VALUES (?, ?, ?, 1)
         ON CONFLICT (player, kind) DO UPDATE SET
           used = CASE WHEN billing_usage.day = excluded.day THEN billing_usage.used + 1 ELSE 1 END,
           day = excluded.day
         WHERE billing_usage.day != excluded.day OR billing_usage.used < ?`,
        actor.id,
        kind,
        day,
        max,
      );
      if (!changes) throw new HttpError(429, refusal, 'limit');
      try {
        return await work();
      } catch (e) {
        await store.run(
          'UPDATE billing_usage SET used = used - 1 WHERE player = ? AND kind = ? AND day = ? AND used > 0',
          actor.id,
          kind,
          day,
        );
        throw e;
      }
    },
  };
}

/** The different games each player started today, as a JSON list. One row per player. */
export const GAMES_SQL = `
CREATE TABLE billing_games (
  player TEXT PRIMARY KEY,
  day TEXT NOT NULL,
  games TEXT NOT NULL
);
`;

export function createGames(store: Store, now = () => Date.now()) {
  const read = async (player: string, day: string): Promise<string[]> => {
    const row = await store.get<{ games: string }>(
      'SELECT games FROM billing_games WHERE player = ? AND day = ?',
      player,
      day,
    );
    return row ? JSON.parse(row.games) : [];
  };
  const write = (player: string, day: string, games: string[]) =>
    store.run(
      `INSERT INTO billing_games (player, day, games) VALUES (?, ?, ?)
       ON CONFLICT (player) DO UPDATE SET day = excluded.day, games = excluded.games`,
      player,
      day,
      JSON.stringify(games),
    );
  const alone = <T>(player: string, work: () => Promise<T>) =>
    store.tx(async () => {
      await store.guard(`games:${player}`);
      return work();
    });

  return {
    async games(actor: Actor): Promise<GamesToday | null> {
      const most = allowance(actor, 'dailyGames');
      if (most === null || !hasAccount(actor)) return null;
      const day = platformDay(now());
      return { day, played: await read(actor.id!, day), most };
    },
    async count<T>(actor: Actor, game: string, work: () => Promise<T>): Promise<T> {
      const most = allowance(actor, 'dailyGames');
      if (most === null || !hasAccount(actor)) return work();
      const player = actor.id!;
      const day = platformDay(now());
      const added = await alone(player, async () => {
        const played = await read(player, day);
        if (played.includes(game)) return false;
        if (played.length >= most) throw new HttpError(429, gamesUsedUp(most), 'games');
        await write(player, day, [...played, game]);
        return true;
      });
      try {
        return await work();
      } catch (e) {
        if (added)
          await alone(player, async () =>
            write(
              player,
              day,
              (await read(player, day)).filter((g) => g !== game),
            ),
          );
        throw e;
      }
    },
  };
}
