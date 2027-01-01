// Who calls the HTTP routes of a match.
import type { Actor, Resource } from 'zolvery/platform';
import { type App, GUEST_PLAYERS } from '../core/app';
import { type Ctx, HttpError, requireCan } from '../core/http';
import { gameFor } from '../core/shared';
import type { Matches, MatchRecord } from './service';

/** The caller, or the visitor behind a caller without an id. */
export const caller = async (
  app: App,
  { actor, req }: Pick<Ctx, 'actor' | 'req'>,
): Promise<Actor> =>
  actor.id ? actor : ((await app.services.find(GUEST_PLAYERS)?.visitor(req)) ?? actor);

/** The match `:id` names, which the caller must play in. */
export async function ownMatch(app: App, matches: Matches, ctx: Ctx) {
  const actor = await caller(app, ctx);
  if (!actor.id) throw new HttpError(401, 'Sign in first');
  const r = await matches.get(ctx.params.id);
  if (!r?.seats.some((s) => s.player === actor.id))
    throw new HttpError(404, "We couldn't find that game");
  return { r, game: await gameFor(app, actor, r.game), player: actor.id, actor };
}

/** Refuses a move the caller may not make. Matches started as a guest share nothing. */
export const requireMove = (actor: Actor, r: MatchRecord, game: Resource) =>
  requireCan(actor, r.guest ? 'game.daily' : 'game.move', game);
