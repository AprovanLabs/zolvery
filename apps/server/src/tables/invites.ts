// Invitations to a table, sent to friends and to people the inviter has played with.
import { UNHURRIED_KEEP_DAYS } from 'zolvery/platform';
import { inBatches, type Store } from '../core/store';

export const INVITES_SQL = `
CREATE TABLE table_invites (
  tbl TEXT NOT NULL REFERENCES tables (id) ON DELETE CASCADE,
  player TEXT NOT NULL,
  sender TEXT NOT NULL,
  at INTEGER NOT NULL,
  declined INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tbl, player)
);
CREATE INDEX table_invites_player ON table_invites (player, at);
CREATE INDEX table_invites_sender ON table_invites (sender);
`;

export const INVITE_LIMITS = {
  /** How long an invitation waits. */
  keepMs: 2 * 3600_000,
  /** The same at an unhurried table. */
  unhurriedKeepMs: UNHURRIED_KEEP_DAYS * 86_400_000,
  /** Invitations one table may send. */
  perTable: 12,
  /** Invitations waiting for one player. */
  perPlayer: 10,
  /** People offered. */
  partners: 12,
  /** Friends offered beside them. */
  friends: 30,
};

export interface InviteRow {
  tbl: string;
  player: string;
  sender: string;
  at: number;
}

export function createInvites(store: Store, now: () => number) {
  // Each table's pace decides how long its invitations wait.
  const fresh = `EXISTS (SELECT 1 FROM tables t WHERE t.id = table_invites.tbl
    AND ((t.unhurried = 1 AND table_invites.at > ?) OR (t.unhurried = 0 AND table_invites.at > ?)))`;
  const since = () => [now() - INVITE_LIMITS.unhurriedKeepMs, now() - INVITE_LIMITS.keepMs];
  const count = async (sql: string, ...args: (string | number)[]) =>
    (await store.get<{ n: number }>(
      `SELECT count(*) AS n FROM table_invites WHERE ${sql}`,
      ...args,
    ))!.n;
  const full = async (tbl: string, player: string) =>
    (await count('tbl = ?', tbl)) >= INVITE_LIMITS.perTable ||
    (await count(`player = ? AND declined = 0 AND ${fresh}`, player, ...since())) >=
      INVITE_LIMITS.perPlayer;
  return {
    /** Everyone invited to a table, including those who declined. */
    sent: async (tbl: string) =>
      new Set(
        (
          await store.all<{ player: string }>('SELECT player FROM table_invites WHERE tbl = ?', tbl)
        ).map((r) => r.player),
      ),
    waiting: async (player: string) =>
      store.all<InviteRow>(
        `SELECT tbl, player, sender, at FROM table_invites WHERE player = ? AND declined = 0 AND ${fresh} ORDER BY at DESC LIMIT ?`,
        player,
        ...since(),
        INVITE_LIMITS.perPlayer,
      ),
    from: async (tbl: string, player: string) =>
      (
        await store.get<{ sender: string }>(
          `SELECT sender FROM table_invites WHERE tbl = ? AND player = ? AND declined = 0 AND ${fresh}`,
          tbl,
          player,
          ...since(),
        )
      )?.sender ?? null,
    full,
    /** Adds an invitation. False when too many wait. */
    add: async (tbl: string, player: string, sender: string) =>
      store.tx(async () => {
        await store.guard(`invites:${player}`);
        if (await full(tbl, player)) return false;
        await store.run(
          'INSERT INTO table_invites (tbl, player, sender, at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING',
          tbl,
          player,
          sender,
          now(),
        );
        return true;
      }),
    /** Closes an invitation. The row stays, so it isn't sent twice. */
    close: async (tbl: string, player: string) => {
      await store.run(
        'UPDATE table_invites SET declined = 1 WHERE tbl = ? AND player = ?',
        tbl,
        player,
      );
    },
    /** Forgets an invitation that was declined or expired, so it can be sent anew. */
    renew: async (tbl: string, player: string, sender: string) => {
      await store.run(
        `DELETE FROM table_invites WHERE tbl = ? AND player = ? AND sender = ?
         AND (declined = 1 OR NOT ${fresh})`,
        tbl,
        player,
        sender,
        ...since(),
      );
    },
    /** Withdraws what a player sent from a table. */
    withdraw: async (tbl: string, sender: string) => {
      await store.run('DELETE FROM table_invites WHERE tbl = ? AND sender = ?', tbl, sender);
    },
    between: async (a: string, b: string) => {
      await store.run(
        'DELETE FROM table_invites WHERE (player = ? AND sender = ?) OR (player = ? AND sender = ?)',
        a,
        b,
        b,
        a,
      );
    },
    forget: async (player: string) => {
      await store.run('DELETE FROM table_invites WHERE player = ? OR sender = ?', player, player);
    },
    /** The same in batches, outside a transaction. */
    drain: async (player: string) => {
      for (const col of ['player', 'sender'])
        await inBatches(
          store,
          async (limit) =>
            (
              await store.run(
                `DELETE FROM table_invites WHERE ${col} = ? AND tbl IN
                 (SELECT tbl FROM table_invites WHERE ${col} = ? LIMIT ?)`,
                player,
                player,
                limit,
              )
            ).changes,
        );
    },
  };
}
