import {
  type Actor,
  BOT_STRENGTHS,
  botName,
  CHALLENGES,
  can,
  challengeBoard,
  type DailyContent,
  dailyAction,
  type GameDetail,
  hasAccount,
  isJudged,
  type LiveMatch,
  type MoveReply,
  type Progress,
  type SendMove,
  type StartMatch,
  type Unfinished,
} from 'zolvery/platform';
import {
  cadenceDay,
  isDaily,
  isDay,
  platformDay,
  resolveSettings,
  type Settings,
  seatsFit,
} from 'zolvery/runtime';
import { BOARDS } from '../boards/service';
import { defineFeature, GUEST_PLAYERS, PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { type Ctx, HttpError, requireCan } from '../core/http';
import { crowded, limiter } from '../core/limit';
import { body, gameFor, intParam, offered, serializer, withinAllowance } from '../core/shared';
import { caller, createMoves, MOVES, ownMatch } from './caller';
import {
  APART_SQL,
  ARRIVAL_SQL,
  BOTTING_SQL,
  CASUAL_SQL,
  CONCEDED_SQL,
  GUEST_SQL,
  LOGGED_SQL,
  MATCHED_SQL,
  MATCHES_SQL,
  PLAYED_SQL,
  RULES_SQL,
  SERIES_SQL,
} from './schema';
import { createMatches, MATCHES, type MatchRecord, type Player } from './service';

/** One person and enough bots to fill the table. */
function seating(game: GameDetail, actor: Actor, o: Partial<StartMatch>): Player[] {
  const { seats, hasBot, onlineOnly } = game.manifest;
  if (onlineOnly) throw new HttpError(400, 'This game is played only at online tables');
  const n = o.seats ?? seats.min;
  const bot = o.bot ?? 'medium';
  if (!seatsFit(game.manifest, n)) throw new HttpError(400, 'Wrong number of seats');
  if (!BOT_STRENGTHS.includes(bot)) throw new HttpError(400, 'Unknown bot strength');
  if (n > 1 && !hasBot) throw new HttpError(400, 'This game needs other players');
  return Array.from({ length: n }, (_, i) =>
    i === 0
      ? { player: actor.id, name: actor.name }
      : { player: null, name: botName(i, n - 1), bot },
  );
}

/** The seats of a match someone asks for, and whether it is today's daily match. */
function plan(game: GameDetail, actor: Actor, o: Partial<StartMatch>) {
  const optional = !!game.manifest.daily?.optional;
  if (o.daily !== undefined && typeof o.daily !== 'boolean')
    throw new HttpError(400, 'daily is true or false');
  const seats = seating(game, actor, optional && o.daily ? { ...o, seats: o.seats ?? 1 } : o);
  try {
    const daily = isDaily(game.manifest, {
      seats: seats.map((s) => ({ name: s.name, bot: null })),
      daily: o.daily,
    });
    return { seats, daily };
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
}

export default defineFeature({
  name: 'matches',
  after: ['auth', 'boards'],
  migrations: [
    MATCHES_SQL,
    LOGGED_SQL,
    CONCEDED_SQL,
    RULES_SQL,
    CASUAL_SQL,
    BOTTING_SQL,
    SERIES_SQL,
    PLAYED_SQL,
    ARRIVAL_SQL,
    APART_SQL,
    GUEST_SQL,
    MATCHED_SQL,
  ],
  async setup(app) {
    const matches = await createMatches(app);
    app.services.provide(MATCHES, matches);
    const players = app.services.get(PLAYERS);
    players.onDelete(async (id) => matches.forget(id), { drain: (id) => matches.drain(id) });
    const guests = app.services.find(GUEST_PLAYERS);
    guests?.onMerge(async (guest, account) => matches.transfer(guest, account));
    guests?.onJoin((guest, account) => matches.settleGuest(guest, account));
    if (guests)
      matches.onMove(async (after, before) => {
        if (
          after.casual &&
          after.result?.forfeit === undefined &&
          after.match?.seq !== before.match?.seq
        ) {
          const seat = await matches.mover(after.id);
          const who = seat === null ? null : after.seats[seat]?.player;
          if (who) await guests.played(who);
        }
      });
    const D = BUDGET.guests.daily;
    const HOUR = 3600_000;
    const guestStarts = app.clientLimit(D.perClientHour, HOUR);
    const guestStartsAll = limiter(D.perHour, HOUR);
    /** Throws when a guest, or guests in all, have started enough daily matches. */
    const guestMay = async (req: Ctx['req'], player: string) => {
      const n = await matches.count(player, Date.now() - HOUR, true);
      if (n.all >= D.kept || n.recent >= D.each)
        throw new HttpError(
          429,
          "You've played a lot without an account. Sign in to keep playing.",
          'limit',
        );
      try {
        guestStarts(req);
        guestStartsAll('all');
      } catch {
        throw crowded();
      }
    };
    const starts = limiter(30, 60_000);
    const moves = createMoves(app, matches);
    app.services.provide(MOVES, moves.service);

    // Once every feature has set up the catalog, and before conceded matches settle.
    app.onStart(async () => {
      await matches.carryOver().catch((e) => console.error(e));
      await matches.sweep();
    });
    app.every(3600_000, async () => matches.sweep());

    const view = (r: MatchRecord, game: GameDetail, player: string): Promise<LiveMatch> =>
      matches.view(r, player, game);

    const mine = (ctx: Ctx) => ownMatch(app, matches, ctx);

    // One start at a time per player and game, so two tabs share a match.
    const serial = serializer();

    const gone = async (r: MatchRecord, game: GameDetail) =>
      r.version !== game.version && (await app.catalog.rules(r.version)) === null;

    const sharing = () => app.services.get(BOARDS).sharing;

    /** Reopens or starts the match that plays one shared entry. */
    async function challenge(req: Ctx['req'], game: GameDetail, actor: Actor, link: unknown) {
      const player = actor.id!;
      const guest = !hasAccount(actor);
      const found = await sharing().open(link, player);
      if (!found?.playable || found.game !== game.slug)
        throw new HttpError(404, 'That entry is gone');
      if (found.author === player) throw new HttpError(403, 'This entry is your own');
      const last = await matches.archived(game.slug, CHALLENGES, player, found.id);
      if (last?.match && last.status !== 'closed' && !(await gone(last, game))) return last;
      starts(player);
      if (guest) await guestMay(req, player);
      const { seats } = plan(game, actor, { daily: true });
      const entry = { game: game.slug, series: CHALLENGES, key: found.id };
      return matches.create({ game, seats, entry, guest });
    }

    async function start(req: Ctx['req'], game: GameDetail, actor: Actor, o: Partial<StartMatch>) {
      const player = actor.id!;
      const guest = !hasAccount(actor);
      if (o.arrived !== undefined && game.manifest.boards.some(isJudged))
        await sharing().arrived(game.slug, player, o.arrived);
      if (o.challenge !== undefined) return challenge(req, game, actor, o.challenge);
      const { seats, daily } = plan(game, actor, o);
      // Everyone plays the daily match on the same terms.
      let settings: Settings = {};
      if (!daily) {
        try {
          settings = resolveSettings(game.manifest.settings, o.settings ?? {});
        } catch (e) {
          throw new HttpError(400, (e as Error).message);
        }
      }
      let current = await matches.current(game.slug, player, daily);
      // Other solo matches start ranked, so an unranked one outlived a reset of the boards.
      if (current && ((!current.ranked && !current.guest) || (await gone(current, game)))) {
        await matches.abandon(current.id);
        current = null;
      }
      // A real-time run that began can't be resumed.
      let fresh = o.fresh;
      if (current?.mode === 'replay' && current.match?.seq) {
        await matches.close(current.id);
        current = null;
        fresh = true;
      }
      // The caller passed `game.rank`, so an entry begun as a guest may now be published.
      const claim = (r: MatchRecord) => (guest ? r : matches.claim(r, actor.name));
      if (daily) {
        if (!guest) await matches.claimEarlier(game, player, actor.name);
        if (current) return (await claim(current)) ?? current;
        const today = await matches.today(game, player);
        const last = today.match && (await matches.get(today.match.id));
        // Show the last match when the player returns or has no attempts left.
        if (last?.match && (!fresh || today.used >= today.attempts) && !(await gone(last, game))) {
          const kept = await claim(last);
          if (kept) return kept;
        }
      } else if (
        current &&
        !o.fresh &&
        JSON.stringify(current.match?.settings) === JSON.stringify(settings) &&
        current.seats.length === seats.length &&
        current.seats.every((s, i) => s.bot === (seats[i].bot ?? null))
      )
        return current;
      starts(player);
      if (guest) await guestMay(req, player);
      const create = () => matches.create({ game, seats, settings, daily, solo: true, guest });
      const made = await (daily ? create() : withinAllowance(app, actor, create));
      if (current) await matches.close(current.id);
      return made;
    }

    app.route('POST /api/matches', async (ctx) => {
      const o = body<StartMatch>(await ctx.body());
      const actor = await caller(app, ctx);
      const game = await gameFor(app, ctx.actor, o.game);
      // Without an account, only today's daily match runs here.
      const action = guests && game.manifest.daily ? dailyAction(actor) : 'game.rank';
      requireCan(ctx.actor, action, game);
      if (o.challenge !== undefined) {
        if (!challengeBoard(game.manifest)) throw new HttpError(404, 'That entry is gone');
      } else if (action === 'game.daily' && !plan(game, actor, o).daily)
        requireCan(ctx.actor, 'game.rank', game);
      const open = async (who: Actor) =>
        view(
          await serial(`${who.id}\n${game.slug}`, () => start(ctx.req, game, who, o)),
          game,
          who.id!,
        );
      return actor.id ? open(actor) : guests!.visit(ctx, open);
    });

    app.route('GET /api/matches/:id', async (ctx) => {
      const { r, game, player } = await mine(ctx);
      return view(r, game, player);
    });

    app.route('POST /api/matches/:id/moves', async (ctx): Promise<MoveReply> => {
      const actor = await caller(app, ctx);
      const sent = () => ctx.body().then((b) => body<SendMove>(b));
      const { out, game, player } = await moves.take(actor, ctx.req, ctx.params.id, sent);
      return {
        ok: out.ok,
        ...(out.reason ? { reason: out.reason } : {}),
        match: await view(out.record, game, player),
      };
    });

    // Ends a solo match as starting another would. Daily matches keep their
    // spent attempt, and matches at tables end through the table.
    app.route('POST /api/matches/:id/close', async (ctx) => {
      const { r, game, player, actor } = await mine(ctx);
      requireCan(actor, 'game.play', game);
      if (!r.solo || r.daily) throw new HttpError(409, "This game can't be discarded");
      await serial(`${player}\n${game.slug}`, () => matches.close(r.id));
      return { ok: true };
    });

    app.route('GET /api/games/:slug/unfinished', async ({ actor, params }) => {
      const game = await gameFor(app, actor, params.slug);
      const r = actor.id ? await matches.current(game.slug, actor.id, false) : null;
      // Only matches `start` would resume, and only once someone has moved.
      if (!r?.ranked || !r.match?.seq || r.mode === 'replay' || (await gone(r, game))) return null;
      const found: Unfinished = {
        id: r.id,
        seats: r.seats.length,
        bot: r.seats.find((s) => s.bot)?.bot ?? null,
        settings: r.match.settings,
        at: r.touchedAt,
      };
      return found;
    });

    app.route('GET /api/games/:slug/today', async (ctx) =>
      matches.today(await gameFor(app, ctx.actor, ctx.params.slug), (await caller(app, ctx)).id),
    );

    app.route('GET /api/today', async (ctx): Promise<Progress> => {
      const offers = offered(ctx.url);
      const { actor } = ctx;
      const who = await caller(app, ctx);
      const player = who.id;
      if (!player) return {};
      const boards = app.services.get(BOARDS);
      const games = (await app.catalog.list()).filter(
        (g) => offers(g) && can(actor, 'game.view', g),
      );
      const played = await matches.playedToday(player, games);
      const asked = (hasAccount(who) ? games : []).flatMap((g) => {
        const board = g.manifest.boards.find((b) => b.period === 'day');
        return board ? [{ game: g.slug, board }] : [];
      });
      const places = await boards.standings(asked, player);
      const ranks = new Map(asked.map((a, i) => [a.game, places[i]?.rank ?? null]));
      const out: Progress = {};
      for (const g of games) {
        const rank = ranks.get(g.slug) ?? null;
        const status = played.get(g.slug) ?? (rank === null ? null : 'finished');
        if (status) out[g.slug] = { status, rank };
      }
      return out;
    });

    // Profiles are public, so their results are too.
    app.route('GET /api/players/:id/matches', async ({ actor, params, url, require }) => {
      const p = await players.get(params.id);
      if (!p || !can(actor, 'player.view', { ownerId: p.id, hidden: p.hidden }))
        throw new HttpError(404, "That player doesn't exist");
      const offers = offered(url);
      const casual = url.searchParams.get('casual') === '1';
      // Casual results are private to the player.
      if (casual) require('account.edit', { ownerId: p.id });
      const seen = new Map(
        (await app.catalog.list())
          .filter((g) => offers(g) && can(actor, 'game.view', g))
          .map((g) => [g.slug, g.manifest.name]),
      );
      const q = url.searchParams;
      const before = Number(q.get('before')) || undefined;
      const h = await matches.history(params.id, {
        only: [...seen.keys()],
        game: q.get('game') ?? undefined,
        limit: intParam(q.get('limit'), 20, 50),
        before,
        casual,
      });
      // A game renamed since the match shows its current name.
      return {
        ...h,
        matches: h.matches.map((m) => ({ ...m, title: seen.get(m.game) ?? m.title })),
      };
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
      const from = ctx.url.searchParams.get('from') ?? cadenceDay(game.manifest, platformDay());
      const to = ctx.url.searchParams.get('to') ?? '9999-12-31';
      if (!isDay(from) || !isDay(to)) throw new HttpError(400, 'Use days like 2026-01-31');
      const days = new Map(
        (await matches.content.list(game.slug, from, to)).map((d) => [d.day, d]),
      );
      for (const d of (await matches.content.held?.list(game.slug, from, to)) ?? [])
        days.set(d.day, { ...d, held: true });
      return [...days.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
    });
    app.route(`PUT ${base}/:day`, async (ctx) => {
      const game = await authored(ctx);
      ctx.require('game.author', game);
      const { content } = body<DailyContent>(await ctx.body());
      // Weekly games keep content under the first day of the week.
      const day = isDay(ctx.params.day)
        ? cadenceDay(game.manifest, ctx.params.day)
        : ctx.params.day;
      const hold = matches.content.held;
      if (hold) {
        const checked = await matches.content.check(game, day, content);
        if (await hold.keep(ctx.actor, game, day, checked)) return { day, content, held: true };
        if (!(await matches.content.put(game.slug, day, checked)))
          throw new HttpError(409, 'Players have already started that day');
        return { day, content };
      }
      await matches.content.set(game, day, content);
      return { day, content };
    });
    app.route(`DELETE ${base}/:day`, async (ctx) => {
      const game = await authored(ctx);
      // Removing what waits leaves the approved content in place.
      if (await matches.content.held?.drop(game.slug, ctx.params.day)) return { ok: true };
      await matches.content.remove(game.slug, ctx.params.day);
      return { ok: true };
    });
  },
});
