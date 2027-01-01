// API tokens. Only their hashes are stored, and they act with the player's current roles.
import type { IncomingMessage } from 'node:http';
import {
  type Actor,
  can,
  isScope,
  type NewToken,
  type Scope,
  TOKEN_NAME_MAX,
  TOKEN_PREFIX,
  type TokenInfo,
} from 'zolvery/platform';
import { tokenActor } from '../core/auth';
import { BUDGET } from '../core/config';
import { HttpError } from '../core/http';
import type { Store } from '../core/store';
import { hash, type PlayerRow, SESSION_MS, toActor, token } from './players';

interface Row {
  id: string;
  name: string;
  scope: Scope;
  created: number;
  expires: number;
  used: number | null;
}

const info = (r: Row): TokenInfo => ({
  id: r.id,
  name: r.name,
  scope: r.scope,
  createdAt: r.created,
  expiresAt: r.expires,
  usedAt: r.used,
});

/** The API token a request carries. Other bearer credentials are ignored. */
export function bearer(req: IncomingMessage): string | null {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? '');
  return m?.[1].startsWith(TOKEN_PREFIX) ? m[1] : null;
}

export function createTokens(db: Store) {
  return {
    list: async (player: string) =>
      (
        await db.all<Row>(
          'SELECT * FROM api_tokens WHERE player = ? AND expires > ? ORDER BY created DESC, id DESC',
          player,
          Date.now(),
        )
      ).map(info),

    async create(actor: Actor, body: Record<string, unknown>): Promise<NewToken> {
      const { scope, name: raw = '' } = body;
      if (!isScope(scope)) throw new HttpError(400, 'Choose what the token may do');
      if (typeof raw !== 'string' || raw.length > TOKEN_NAME_MAX)
        throw new HttpError(400, `Use ${TOKEN_NAME_MAX} characters or fewer`);
      // Every scope so far is for making games.
      if (!can(actor, 'game.create')) throw new HttpError(403, 'Only makers can create tokens');
      return db.tx(async () => {
        await db.guard(`auth:tokens:${actor.id}`);
        const now = Date.now();
        await db.run('DELETE FROM api_tokens WHERE player = ? AND expires <= ?', actor.id, now);
        const { n } = (await db.get<{ n: number }>(
          'SELECT COUNT(*) AS n FROM api_tokens WHERE player = ?',
          actor.id,
        ))!;
        if (n >= BUDGET.auth.tokensPerPlayer) throw new HttpError(409, 'Revoke an old token first');
        const secret = TOKEN_PREFIX + token();
        const row: Row = {
          id: token(9),
          name: raw.trim() || 'CLI',
          scope,
          created: now,
          expires: now + SESSION_MS,
          used: null,
        };
        await db.run(
          'INSERT INTO api_tokens (id, hash, player, name, scope, created, expires) VALUES (?, ?, ?, ?, ?, ?, ?)',
          row.id,
          hash(secret),
          actor.id,
          row.name,
          scope,
          now,
          row.expires,
        );
        return { ...info(row), token: secret };
      });
    },

    async revoke(player: string, id: string) {
      if (!(await db.run('DELETE FROM api_tokens WHERE player = ? AND id = ?', player, id)).changes)
        throw new HttpError(404, 'That token is already gone');
    },

    /** The player behind a token, limited to its scope and never a moderator. */
    async identify(secret: string, accepts: (p: PlayerRow) => boolean): Promise<Actor> {
      const now = Date.now();
      const r = await db.get<PlayerRow & { tid: string; scope: Scope; used: number | null }>(
        `SELECT p.*, t.id AS tid, t.scope, t.used FROM api_tokens t JOIN players p ON p.id = t.player
         WHERE t.hash = ? AND t.expires > ? AND NOT EXISTS
           (SELECT 1 FROM suspensions s WHERE s.player = p.id)`,
        hash(secret),
        now,
      );
      if (!r || !accepts(r)) throw new HttpError(401, 'That token is invalid or has expired');
      if (!r.used || now - r.used > 60_000)
        await db.run('UPDATE api_tokens SET used = ? WHERE id = ?', now, r.tid);
      return tokenActor(toActor(r), r.scope);
    },
  };
}
