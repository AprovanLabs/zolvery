import {
  type Actor,
  can,
  type DailyContent,
  type GameDetail,
  type LiveMatch,
  type MoveReply,
  type Progress,
  type SendMove,
  type StartMatch,
} from 'zolvery/platform';
import {
  isDaily,
  isDay,
  platformDay,
  resolveSettings,
  type Settings,
  type Strength,
} from 'zolvery/runtime';
import { BOARDS } from '../boards/service';
import { defineFeature, PLAYERS } from '../core/app';
import { type Ctx, HttpError } from '../core/http';
import { MATCHES_SQL } from './schema';
import { createMatches, MATCHES, type MatchRecord, type Player } from './service';
import { body, gameFor, intParam, limiter } from './shared';

const STRENGTHS: Strength[] = ['easy', 'medium', 'hard'];

/** One person and enough bots to fill the table. */
function seating(game: GameDetail, actor: Actor, o: Partial<StartMatch>): Player[] {
  const { seats, hasBot } = game.manifest;
  const n = o.seats ?? seats.min;
  const bot = o.bot ?? 'medium';
  if (!Number.isInteger(n) || n < seats.min || n > seats.max)
    throw new HttpError(400, 'Wrong number of seats');
  if (!STRENGTHS.includes(bot)) throw new HttpError(400, 'Unknown bot strength');
  if (n > 1 && !hasBot) throw new HttpError(400, 'This game needs other players');
  return Array.from({ length: n }, (_, i) =>
    i === 0
      ? { player: actor.id, name: actor.name }
      : { player: null, name: n > 2 ? `Bot ${i}` : 'Bot', bot },
  );
}

export default defineFeature({
  name: 'matches',
  after: ['auth', 'boards'],
  migrations: [MATCHES_SQL],
  setup(app) {
    const matches = createMatches(app);
    app.services.provide(MATCHES, matches);
    const players = app.services.get(PLAYERS);
    players.onDelete((id) => matches.forget(id));
    const starts = limiter(30, 60_000);
    const moves = limiter(300, 60_000);

    matches.sweep();
    const timer = setInterval(() => {
      try {
        matches.sweep();
      } catch (e) {
        console.error(e);
      }
    }, 3600_000).unref();
    app.onClose(() => clearInterval(timer));

    const view = async (r: MatchRecord, game: GameDetail, player: string): Promise<LiveMatch> => ({
      id: r.id,
      game: r.game,
      version: r.version,
      frame: r.frame,
      ranked: r.ranked,
      daily: r.daily,
      status: r.status,
      observation: await matches.observe(r, player),
      today: game.manifest.daily ? matches.today(game, player) : null,
    });

    const mine = async ({ actor, params }: Ctx) => {
      if (!actor.id) throw new HttpError(401, 'Sign in first');
      const r = matches.get(params.id);
      if (!r?.seats.some((s) => s.player === actor.id)) throw new HttpError(404, 'No such match');
      return { r, game: await gameFor(app, actor, r.game), player: actor.id };
    };

    // One start at a time per player and game, so two tabs share a match.
    const starting = new Map<string, Promise<unknown>>();
    function serial<T>(k: string, work: () => Promise<T>): Promise<T> {
      const run = (starting.get(k) ?? Promise.resolve()).then(work);
      const tail = run.catch(() => undefined);
      starting.set(k, tail);
      void tail.then(() => starting.get(k) === tail && starting.delete(k));
      return run;
    }

    const gone = async (r: MatchRecord, game: GameDetail) =>
      r.version !== game.version && (await app.catalog.rules(r.version)) === null;

    async function start(game: GameDetail, actor: Actor, o: Partial<StartMatch>) {
      const player = actor.id!;
      const optional = !!game.manifest.daily?.optional;
      if (o.daily !== undefined && typeof o.daily !== 'boolean')
        throw new HttpError(400, 'daily is true or false');
      const seats = seating(game, actor, optional && o.daily ? { ...o, seats: o.seats ?? 1 } : o);
      let daily: boolean;
      try {
        daily = isDaily(game.manifest, {
          seats: seats.map((s) => ({ name: s.name, bot: null })),
          daily: o.daily,
        });
      } catch (e) {
        throw new HttpError(400, (e as Error).message);
      }
      // Everyone plays the daily match on the same terms.
      let settings: Settings = {};
      if (!daily) {
        try {
          settings = resolveSettings(game.manifest.settings, o.settings ?? {});
        } catch (e) {
          throw new HttpError(400, (e as Error).message);
        }
      }
      let current = matches.current(game.slug, player, daily);
      // Solo matches start ranked, so an unranked one outlived a reset of the boards.
      if (current && (!current.ranked || (await gone(current, game)))) {
        matches.abandon(current.id);
        current = null;
      }
      if (daily) {
        if (current) return current;
        const today = matches.today(game, player);
        const last = today.match && matches.get(today.match.id);
        // Show the last match when the player returns or has no attempts left.
        if (last?.match && (!o.fresh || today.used >= today.attempts) && !(await gone(last, game)))
          return last;
      } else if (
        current &&
        !o.fresh &&
        JSON.stringify(current.match?.settings) === JSON.stringify(settings) &&
        current.seats.length === seats.length &&
        current.seats.every((s, i) => s.bot === (seats[i].bot ?? null))
      )
        return current;
      starts(player);
      const made = await matches.create({ game, seats, settings, daily, solo: true });
      if (current) matches.close(current.id);
      return made;
    }

    app.route('POST /api/matches', async (ctx) => {
      const o = body<StartMatch>(await ctx.body());
      const game = await gameFor(app, ctx.actor, o.game, 'game.rank');
      if (game.manifest.realtime) throw new HttpError(400, 'This game is played on your device');
      const player = ctx.actor.id!;
      return view(
        await serial(`${player}\n${game.slug}`, () => start(game, ctx.actor, o)),
        game,
        player,
      );
    });

    app.route('GET /api/matches/:id', async (ctx) => {
      const { r, game, player } = await mine(ctx);
      return view(r, game, player);
    });

    app.route('POST /api/matches/:id/moves', async (ctx): Promise<MoveReply> => {
      const { r, game, player } = await mine(ctx);
      ctx.require('game.play', game);
      const { move, seq } = body<SendMove>(await ctx.body());
      if (!Number.isInteger(seq) || seq! < 0) throw new HttpError(400, 'Send the seq of the move');
      moves(player);
      const out = await matches.move(r.id, player, move, seq);
      return {
        ok: out.ok,
        ...(out.reason ? { reason: out.reason } : {}),
        match: await view(out.record, game, player),
      };
    });

    app.route('GET /api/games/:slug/today', async ({ actor, params }) =>
      matches.today(await gameFor(app, actor, params.slug), actor.id),
    );

    app.route('GET /api/today', async ({ actor }): Promise<Progress> => {
      const player = actor.id;
      if (!player) return {};
      const played = matches.playedToday(player);
      const boards = app.services.get(BOARDS);
      const out: Progress = {};
      for (const g of await app.catalog.list()) {
        if (!can(actor, 'game.view', g)) continue;
        const daily = g.manifest.boards.find((b) => b.period === 'day');
        const rank = daily ? (boards.standing(g.slug, daily, player)?.rank ?? null) : null;
        const status = played.get(g.slug) ?? (rank === null ? null : 'finished');
        if (status) out[g.slug] = { status, rank };
      }
      return out;
    });

    // Profiles are public, so their results are too.
    app.route('GET /api/players/:id/matches', async ({ actor, params, url }) => {
      if (!players.get(params.id)) throw new HttpError(404, "That player doesn't exist");
      const only = (await app.catalog.list())
        .filter((g) => can(actor, 'game.view', g))
        .map((g) => g.slug);
      const q = url.searchParams;
      const before = Number(q.get('before')) || undefined;
      return matches.history(params.id, {
        only,
        game: q.get('game') ?? undefined,
        limit: intParam(q.get('limit'), 20, 50),
        before,
      });
    });

    const authored = async ({ actor, params, require }: Ctx) => {
      const game = await gameFor(app, actor, params.slug);
      // First-party games have no owner, so moderators supply their content.
      if (game.ownerId !== null || !can(actor, 'moderate')) require('game.edit', game);
      return game;
    };
    const base = '/api/games/:slug/content';
    app.route(`GET ${base}`, async (ctx) => {
      const game = await authored(ctx);
      const from = ctx.url.searchParams.get('from') ?? platformDay();
      const to = ctx.url.searchParams.get('to') ?? '9999-12-31';
      if (!isDay(from) || !isDay(to)) throw new HttpError(400, 'Use days like 2026-01-31');
      return matches.content.list(game.slug, from, to);
    });
    app.route(`PUT ${base}/:day`, async (ctx) => {
      const game = await authored(ctx);
      const { content } = body<DailyContent>(await ctx.body());
      await matches.content.set(game, ctx.params.day, content);
      return { day: ctx.params.day, content };
    });
    app.route(`DELETE ${base}/:day`, async (ctx) => {
      const game = await authored(ctx);
      matches.content.remove(game.slug, ctx.params.day);
      return { ok: true };
    });
  },
});
