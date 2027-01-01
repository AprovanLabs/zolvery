// Who calls the HTTP routes of a match, and the checks their moves pass.
import type { IncomingMessage } from 'node:http';
import { type Actor, can, type Resource, type SendMove } from 'zolvery/platform';
import type { Move } from 'zolvery/runtime';
import { type App, GUEST_PLAYERS, serviceKey } from '../core/app';
import { BUDGET } from '../core/config';
import { type Ctx, HttpError, requireCan } from '../core/http';
import { limiter } from '../core/limit';
import { gameFor } from '../core/shared';
import type { Matches, MatchRecord, Moved } from './service';

/** The caller, or the visitor behind a caller without an id. */
export const caller = async (
  app: App,
  { actor, req }: Pick<Ctx, 'actor' | 'req'>,
): Promise<Actor> =>
  actor.id ? actor : ((await app.services.find(GUEST_PLAYERS)?.visitor(req)) ?? actor);

async function seatedIn(app: App, matches: Matches, actor: Actor, id: string) {
  if (!actor.id) throw new HttpError(401, 'Sign in first');
  const r = await matches.get(id);
  if (!r?.seats.some((s) => s.player === actor.id))
    throw new HttpError(404, "We couldn't find that game");
  return { r, game: await gameFor(app, actor, r.game), player: actor.id, actor };
}

/** The match `:id` names, which the caller must play in. */
export async function ownMatch(app: App, matches: Matches, ctx: Ctx) {
  return seatedIn(app, matches, await caller(app, ctx), ctx.params.id);
}

/** Matches started as a guest share nothing. */
const moveAction = (r: MatchRecord) => (r.guest ? 'game.daily' : 'game.move');

/** Refuses a move the caller may not make. */
export const requireMove = (actor: Actor, r: MatchRecord, game: Resource) =>
  requireCan(actor, moveAction(r), game);

/**
 * Moves players send through something other than `POST /api/matches/:id/moves`.
 * They pass the same checks and count against the same limits.
 */
export interface Moves {
  /**
   * Whether `actor` may move in `r` at all. False when terms are due. `game`
   * is as `gameFor` resolves it for `actor`. Whose turn it is plays no part.
   */
  allowed(actor: Actor, r: MatchRecord, game: Resource): boolean;
  /**
   * Plays `move` only while the match is at exactly `seq`. Otherwise answers
   * `stale` with the current record, unless this same move already landed
   * there, which succeeds without playing again. Throws as the route does.
   */
  play(actor: Actor, req: IncomingMessage, id: string, move: Move, seq: number): Promise<Moved>;
}
export const MOVES = serviceKey<Moves>('moves');

export function createMoves(app: App, matches: Matches) {
  const moves = limiter(300, 60_000);
  const guestMoves = app.clientLimit(BUDGET.guests.movesPerClient, 60_000);

  /** Reads what was sent only once the caller may move. */
  async function take(
    actor: Actor,
    req: IncomingMessage,
    id: string,
    sent: () => Promise<Partial<SendMove>>,
    strict = false,
  ) {
    const { r, game, player } = await seatedIn(app, matches, actor, id);
    requireMove(actor, r, game);
    const { move, seq } = await sent();
    if (!Number.isInteger(seq) || seq! < 0) throw new HttpError(400, 'Send the seq of the move');
    moves(player);
    if (actor.guest) guestMoves(req);
    const out = strict
      ? await matches.move(r, player, move, seq!, true)
      : await matches.submit(r, player, move, seq!);
    return { out, game, player };
  }

  const service: Moves = {
    allowed: (actor, r, game) =>
      !!actor.id &&
      r.seats.some((s) => s.player === actor.id) &&
      can(actor, 'game.view', game) &&
      can(actor, moveAction(r), game),
    async play(actor, req, id, move, seq) {
      return (await take(actor, req, id, async () => ({ move, seq }), true)).out;
    },
  };
  return { take, service };
}
