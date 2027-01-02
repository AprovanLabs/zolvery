import { type CastVote, can } from 'zolvery/platform';
import { isDay } from 'zolvery/runtime';
import { defineFeature, GUEST_PLAYERS, PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { type Ctx, HttpError } from '../core/http';
import { limiter } from '../core/limit';
import { body, gameFor, intParam } from '../core/shared';
import { offerTotals } from '../core/totals';
import { JUDGED_SQL } from './judged';
import { POINTS_SQL, points } from './points';
import { REACTIONS_SQL } from './reactions';
import { SCREENED_SQL } from './screened';
import { BOARDS, createBoards, EPOCHS_SQL } from './service';
import { HIDDEN_SQL, rankSql, SHOWN } from './standings';
import { VOTES_SQL, votes } from './votes';

const dayOf = (v: unknown) => {
  if (v === undefined || v === null) return undefined;
  if (!isDay(v)) throw new HttpError(400, 'Use a day like 2026-01-31');
  return v;
};

export default defineFeature({
  name: 'boards',
  after: ['auth'],
  migrations: [
    EPOCHS_SQL + POINTS_SQL + VOTES_SQL,
    HIDDEN_SQL,
    rankSql('board_points', 'game, board, period, player'),
    rankSql('board_entries', 'id'),
    JUDGED_SQL,
    REACTIONS_SQL,
    SCREENED_SQL,
  ],
  setup(app) {
    app.rankings.set('points', points(app.store));
    app.rankings.set('votes', votes(app.store));
    const boards = createBoards(app);
    app.services.provide(BOARDS, boards);
    const players = app.services.get(PLAYERS);
    players.onDelete(async (id) => boards.forget(id), { drain: (id) => boards.drain(id) });
    app.services
      .find(GUEST_PLAYERS)
      ?.onMerge((guest, account) => boards.sharing.merge(guest, account));
    players.onHide(async (id, hidden) => boards.hidePlayer(id, hidden));
    app.every(3600_000, () => boards.sweep());
    offerTotals(app, async ({ from, to }) => {
      const shown = `e.hidden = 0 AND e.house = 0 AND e.${SHOWN}`;
      const read = (sql: string) =>
        app.store.all<{ game: string; n: number; players: number }>(
          `${sql} GROUP BY e.game ORDER BY e.game LIMIT ${BUDGET.insights.totals}`,
          from,
          to,
        );
      const kinds: [string, string][] = [
        [
          'entries',
          `SELECT e.game, count(*) AS n, count(DISTINCT e.player) AS players FROM board_entries e
           WHERE ${shown} AND e.at >= ? AND e.at < ?`,
        ],
        [
          'judgments',
          `SELECT e.game, count(*) AS n, count(DISTINCT v.voter) AS players FROM board_votes v
           JOIN board_entries e ON e.id = v.entry WHERE ${shown} AND v.at >= ? AND v.at < ?`,
        ],
        ...(['like', 'answer'] as const).map((k): [string, string] => [
          k === 'like' ? 'entry_likes' : 'entry_answers',
          `SELECT e.game, count(*) AS n, count(DISTINCT r.who) AS players FROM board_reactions r
           JOIN board_entries e ON e.id = r.entry
           WHERE ${shown} AND r.kind = '${k}' AND r.at >= ? AND r.at < ?`,
        ]),
      ];
      const out = [];
      for (const [what, sql] of kinds)
        for (const r of await read(sql))
          out.push({ what, game: r.game, players: r.players, figures: { count: r.n } });
      return out;
    });
    const limit = limiter(60, 60_000);

    const find = async ({ actor, params }: Ctx) => {
      const game = await gameFor(app, actor, params.slug);
      const board = game.manifest.boards.find((b) => b.id === params.board);
      if (!board) throw new HttpError(404, "We couldn't find that leaderboard");
      return { game, board };
    };
    const base = '/api/games/:slug/boards';

    app.route(`GET ${base}`, async ({ actor, params }) => {
      const game = await gameFor(app, actor, params.slug);
      return boards.overview(game.slug, game.manifest, actor.id);
    });
    app.route(`GET ${base}/:board`, async (ctx) => {
      const { game, board } = await find(ctx);
      const q = ctx.url.searchParams;
      return boards.list(game.slug, board, {
        day: dayOf(q.get('day')),
        limit: intParam(q.get('limit'), 10, 100),
        viewer: ctx.actor.id,
      });
    });
    app.route(`GET ${base}/:board/entries`, async (ctx) => {
      const { game, board } = await find(ctx);
      return boards.sheet(game.slug, board, ctx.actor.id, can(ctx.actor, 'moderate'));
    });
    app.route(`POST ${base}/:board/entries/:entry`, async (ctx) => {
      const { game, board } = await find(ctx);
      // The ranking refuses votes on the voter's own entry.
      ctx.require('vote.cast', { hidden: game.hidden });
      const { value } = body<CastVote>(await ctx.body());
      limit(ctx.actor.id!);
      await boards.vote(game.slug, board, ctx.actor.id!, ctx.params.entry, value as number);
      const sheet = await boards.sheet(game.slug, board, ctx.actor.id, can(ctx.actor, 'moderate'));
      const answered = await boards.answered(game.slug, board, ctx.actor.id!, ctx.params.entry);
      return answered ? { ...sheet, answered } : sheet;
    });
    app.route(
      `POST ${base}/:board/hide`,
      async (ctx) => {
        const { game, board } = await find(ctx);
        const o = body<{ player: string; entry: string; hidden: boolean; day: string }>(
          await ctx.body(),
        );
        if (typeof o.entry === 'string') {
          await boards.hideEntry(game.slug, board, o.entry, o.hidden !== false, ctx.actor.id!);
          return { ok: true };
        }
        if (typeof o.player !== 'string') throw new HttpError(400, 'Name a player');
        await boards.hide(
          game.slug,
          board,
          o.player,
          o.hidden !== false,
          dayOf(o.day),
          ctx.actor.id!,
        );
        return { ok: true };
      },
      { allow: 'moderate' },
    );
    app.route(`POST ${base}/:board/reset`, async (ctx) => {
      const { game, board } = await find(ctx);
      if (!can(ctx.actor, 'moderate')) ctx.require('game.edit', game);
      await boards.reset(game.slug, board.id);
      return { ok: true };
    });
  },
});
