// Invitations to a table, sent to people the inviter has played with.
import type { Store } from '../core/store';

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
  /** Invitations one table may send. */
  perTable: 12,
  /** Invitations waiting for one player. */
  perPlayer: 10,
  /** People offered. */
  partners: 12,
};

export interface InviteRow {
  tbl: string;
  player: string;
  sender: string;
  at: number;
}

export function createInvites(store: Store, now: () => number) {
  const since = () => now() - INVITE_LIMITS.keepMs;
  const count = (sql: string, ...args: (string | number)[]) =>
    store.get<{ n: number }>(`SELECT count(*) AS n FROM table_invites WHERE ${sql}`, ...args)!.n;
  return {
    /** Everyone invited to a table, including those who declined. */
    sent: (tbl: string) =>
      new Set(
        store
          .all<{ player: string }>('SELECT player FROM table_invites WHERE tbl = ?', tbl)
          .map((r) => r.player),
      ),
    waiting: (player: string) =>
      store.all<InviteRow>(
        'SELECT tbl, player, sender, at FROM table_invites WHERE player = ? AND declined = 0 AND at > ? ORDER BY at DESC LIMIT ?',
        player,
        since(),
        INVITE_LIMITS.perPlayer,
      ),
    from: (tbl: string, player: string) =>
      store.get<{ sender: string }>(
        'SELECT sender FROM table_invites WHERE tbl = ? AND player = ? AND declined = 0 AND at > ?',
        tbl,
        player,
        since(),
      )?.sender ?? null,
    full: (tbl: string, player: string) =>
      count('tbl = ?', tbl) >= INVITE_LIMITS.perTable ||
      count('player = ? AND declined = 0 AND at > ?', player, since()) >= INVITE_LIMITS.perPlayer,
    add: (tbl: string, player: string, sender: string) =>
      void store.run(
        'INSERT OR IGNORE INTO table_invites (tbl, player, sender, at) VALUES (?, ?, ?, ?)',
        tbl,
        player,
        sender,
        now(),
      ),
    /** Closes an invitation. The row stays, so it isn't sent twice. */
    close: (tbl: string, player: string) =>
      void store.run(
        'UPDATE table_invites SET declined = 1 WHERE tbl = ? AND player = ?',
        tbl,
        player,
      ),
    /** Withdraws what a player sent from a table. */
    withdraw: (tbl: string, sender: string) =>
      void store.run('DELETE FROM table_invites WHERE tbl = ? AND sender = ?', tbl, sender),
    between: (a: string, b: string) =>
      void store.run(
        'DELETE FROM table_invites WHERE (player = ? AND sender = ?) OR (player = ? AND sender = ?)',
        a,
        b,
        b,
        a,
      ),
    forget: (player: string) =>
      void store.run('DELETE FROM table_invites WHERE player = ? OR sender = ?', player, player),
  };
}
