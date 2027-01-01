// Who may play a private game besides its maker.
import { randomBytes } from 'node:crypto';
import {
  type Actor,
  can,
  type GameDetail,
  type GameInvitation,
  type GameInvites,
  type GameSummary,
  type JoinAsGuest,
  type Joined,
  REVIEW_LIMITS,
} from 'zolvery/platform';
import { ACCESS, type App, BLOCKS, GUEST_PLAYERS, PLAYERS, seenBy } from '../core/app';
import { BUDGET } from '../core/config';
import { type Ctx, HttpError, requireCan } from '../core/http';
import { limiter } from '../core/limit';
import * as sequential from '../core/seq';
import { body, gameFor, listeners } from '../core/shared';
import { MATCHES } from '../matches/service';
import { LISTINGS, PUBLISHING } from '../publish/service';

// `removed` remembers who the maker took off, so the same link can't let them back in.
export const INVITES_SQL = `
CREATE TABLE review_links (
  game TEXT PRIMARY KEY,
  token TEXT NOT NULL UNIQUE
);
CREATE TABLE review_players (
  game TEXT NOT NULL,
  player TEXT NOT NULL,
  owner TEXT NOT NULL,
  at INTEGER NOT NULL,
  removed INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (game, player)
);
CREATE INDEX review_players_player ON review_players (player, at);
CREATE INDEX review_players_owner ON review_players (owner);
`;

const MAX = REVIEW_LIMITS.players;
const PARTNERS = 12;
const REMOVED = 100;

const gone = () => new HttpError(404, 'This invitation has expired or was turned off');
const full = () => new HttpError(409, `This game already has ${MAX} players`);

export function createInvites(app: App) {
  const { store } = app;
  const people = app.services.get(PLAYERS);
  const matches = app.services.get(MATCHES);
  const publishing = app.services.get(PUBLISHING);
  const listings = app.services.get(LISTINGS);
  const blocks = () => app.services.find(BLOCKS);
  const apart = async (a: string, b: string) => !!(await blocks()?.apart(a, b));
  const losers = listeners<[string]>({ strict: true });
  const lost = losers.tell;
  const limit = limiter(BUDGET.review.invitesPerMinute, 60_000);
  const looks = app.clientLimit(60, 60_000);

  const row = async (game: string, player: string) =>
    store.get<{ removed: number }>(
      'SELECT removed FROM review_players WHERE game = ? AND player = ?',
      game,
      player,
    );
  const rows = async (game: string) =>
    store.all<{ player: string; at: number }>(
      'SELECT player, at FROM review_players WHERE game = ? AND removed = 0 ORDER BY at, player',
      game,
    );
  const count = async (game: string) =>
    (await store.get<{ n: number }>(
      'SELECT COUNT(*) AS n FROM review_players WHERE game = ? AND removed = 0',
      game,
    ))!.n;
  /** Keeps two invitations from taking the same last place. */
  const guard = (game: string) => store.guard(`review_players:${game}`);
  const invited = async (game: string, player: string) => (await row(game, player))?.removed === 0;
  /** Invitations wait while a moderator keeps the game unlisted. */
  const admitted = async (game: string, player: string) =>
    !(await listings.withheld(game)) && (await invited(game, player));
  const add = async (game: string, owner: string, player: string) =>
    store.run(
      `INSERT INTO review_players (game, player, owner, at) VALUES (?, ?, ?, ?)
       ON CONFLICT (game, player) DO UPDATE SET owner = excluded.owner, at = excluded.at, removed = 0`,
      game,
      player,
      owner,
      Date.now(),
    );
  const drop = async (game: string, player: string) => {
    if (
      (await store.run('DELETE FROM review_players WHERE game = ? AND player = ?', game, player))
        .changes
    )
      await lost(game);
  };
  const forget = async (game: string) => {
    await store.run('DELETE FROM review_links WHERE game = ?', game);
    await store.run('DELETE FROM review_players WHERE game = ?', game);
  };
  const linkOf = async (game: string) =>
    (await store.get<{ token: string }>('SELECT token FROM review_links WHERE game = ?', game))
      ?.token ?? null;

  /** The game as someone holding an invitation to it would reach it. */
  const offer = (g: { ownerId: string | null; hidden?: boolean }) => ({
    ownerId: g.ownerId,
    hidden: g.hidden,
    invited: true as const,
  });

  /** Whether `maker` may invite `player` directly. */
  const welcome = async (g: { ownerId: string | null; hidden?: boolean }, player: string) => {
    const a = await people.get(player);
    return (
      !!a &&
      player !== g.ownerId &&
      can({ ...a, terms: undefined }, 'game.join', offer(g)) &&
      !(await apart(g.ownerId!, player))
    );
  };
  const grantable = async (slug: string, by: Actor, player: string) => {
    const g = await publishing.game(slug);
    return (
      !!g &&
      g.slug === slug &&
      can(by, 'game.invite', g) &&
      (await count(slug)) < MAX &&
      (await welcome(g, player)) &&
      (await matches.partners(by.id!)).includes(player)
    );
  };

  app.services.provide(ACCESS, {
    invited: admitted,
    players: async (slug) =>
      (await listings.withheld(slug)) ? [] : (await rows(slug)).map((r) => r.player),
    canGrant: grantable,
    grant: async (slug, by, player) =>
      store.tx(async () => {
        await guard(slug);
        if (!(await grantable(slug, by, player))) return false;
        await add(slug, by.id!, player);
        return true;
      }),
    onLose: (hook) => void losers.add(hook),
  });

  publishing.onRetire(forget);
  listings.onChange(async (slug, listed) => {
    if (!listed) await lost(slug);
  });
  people.onDelete(async (id) => {
    await store.run('DELETE FROM review_players WHERE player = ? OR owner = ?', id, id);
  });
  app.services.find(GUEST_PLAYERS)?.onMerge(async (guest, account) => {
    const held = await store.all<{ game: string; owner: string }>(
      'SELECT game, owner FROM review_players WHERE player = ? AND removed = 0',
      guest,
    );
    for (const { game, owner } of held) {
      await store.run('DELETE FROM review_players WHERE game = ? AND player = ?', game, guest);
      // A removal of the account itself stands.
      if (owner !== account && !(await row(game, account)) && !(await apart(owner, account)))
        await add(game, owner, account);
      else if (!(await invited(game, account))) await lost(game);
    }
  });
  app.onStart(() =>
    blocks()?.onBlock(async (viewer, player) => {
      const shared = await store.all<{ game: string }>(
        `SELECT game FROM review_players WHERE removed = 0
         AND ((owner = ? AND player = ?) OR (owner = ? AND player = ?))`,
        viewer,
        player,
        player,
        viewer,
      );
      for (const { game } of shared) {
        await store.run(
          'DELETE FROM review_players WHERE game = ? AND player IN (?, ?)',
          game,
          viewer,
          player,
        );
        await lost(game);
      }
    }),
  );

  const partners = async (g: GameDetail) => {
    const inside = new Set((await rows(g.slug)).map((r) => r.player));
    const out: string[] = [];
    for (const id of await matches.partners(g.ownerId!)) {
      if (out.length === PARTNERS) break;
      if (!inside.has(id) && (await welcome(g, id))) out.push(id);
    }
    return out;
  };

  async function view(g: GameDetail): Promise<GameInvites> {
    const list = await rows(g.slug);
    const others = await partners(g);
    const names = await people.names([...list.map((r) => r.player), ...others]);
    return {
      link: await linkOf(g.slug),
      players: await sequential.map(list, async (r) => ({
        id: r.player,
        name: names.get(r.player) ?? 'Former player',
        at: r.at,
        ...((await people.get(r.player))?.guest ? { guest: true as const } : {}),
      })),
      partners: others.flatMap((id) => (names.has(id) ? [{ id, name: names.get(id)! }] : [])),
      max: MAX,
    };
  }

  const base = '/api/games/:slug/invites';
  const managed = async (ctx: Ctx) => {
    const g = await gameFor(app, ctx.actor, ctx.params.slug, 'game.invite');
    if (!g.private) throw new HttpError(409, 'Everyone can play this game');
    return g;
  };
  const changing = async (ctx: Ctx) => {
    const g = await managed(ctx);
    limit(ctx.actor.id!);
    return g;
  };

  app.route(`GET ${base}`, async (ctx) => view(await managed(ctx)));
  app.route(`POST ${base}/link`, async (ctx) => {
    const g = await changing(ctx);
    const { on } = body<{ on: boolean }>(await ctx.body());
    if (typeof on !== 'boolean') throw new HttpError(400, 'Say whether the link is on');
    await store.tx(async () => {
      if (on) {
        await store.run(
          `INSERT INTO review_links (game, token) VALUES (?, ?)
           ON CONFLICT (game) DO UPDATE SET token = excluded.token`,
          g.slug,
          randomBytes(18).toString('base64url'),
        );
        // The old link is dead, so nobody needs to be kept off it.
        await store.run('DELETE FROM review_players WHERE game = ? AND removed = 1', g.slug);
      } else await store.run('DELETE FROM review_links WHERE game = ?', g.slug);
    });
    return view(g);
  });
  app.route(`POST ${base}`, async (ctx) => {
    const g = await changing(ctx);
    const { player } = body<{ player: string }>(await ctx.body());
    if (typeof player !== 'string') throw new HttpError(400, 'Choose a player');
    await store.tx(async () => {
      await guard(g.slug);
      if (await invited(g.slug, player)) return;
      if (!(await partners(g)).includes(player))
        throw new HttpError(404, "You can't invite that player");
      if ((await count(g.slug)) >= MAX) throw full();
      await add(g.slug, g.ownerId!, player);
    });
    return view(g);
  });
  app.route(`POST ${base}/:player/remove`, async (ctx) => {
    const g = await changing(ctx);
    await store.tx(async () => {
      const { changes } = await store.run(
        'UPDATE review_players SET removed = 1, at = ? WHERE game = ? AND player = ? AND removed = 0',
        Date.now(),
        g.slug,
        ctx.params.player,
      );
      if (!changes) return;
      await store.run(
        `DELETE FROM review_players WHERE game = ? AND removed = 1 AND player NOT IN
         (SELECT player FROM review_players WHERE game = ? AND removed = 1 ORDER BY at DESC LIMIT ?)`,
        g.slug,
        g.slug,
        REMOVED,
      );
      await lost(g.slug);
    });
    return view(g);
  });

  /** The game behind a link, for whoever holds it. */
  async function behind(ctx: Ctx): Promise<GameDetail> {
    looks(ctx.req);
    const slug = (
      await store.get<{ game: string }>(
        'SELECT game FROM review_links WHERE token = ?',
        ctx.params.token,
      )
    )?.game;
    const g = slug ? await app.catalog.get(slug) : null;
    if (!g?.ownerId || g.hidden || g.unlisted) throw gone();
    const me = ctx.actor.id;
    if (me && ((await apart(g.ownerId, me)) || (await row(g.slug, me))?.removed)) throw gone();
    return g;
  }
  const inside = async (a: Actor, g: GameDetail) =>
    !g.private || (!!a.id && can(a, 'game.view', await seenBy(app, a, g)));

  async function accept(a: Actor, g: GameDetail, token: string): Promise<Joined> {
    await store.tx(async () => {
      await guard(g.slug);
      if ((await linkOf(g.slug)) !== token || (await listings.withheld(g.slug))) throw gone();
      if (await inside(a, g)) return;
      requireCan(a, 'game.join', offer(g));
      if ((await apart(g.ownerId!, a.id!)) || (await row(g.slug, a.id!))?.removed) throw gone();
      if ((await count(g.slug)) >= MAX) throw full();
      await add(g.slug, g.ownerId!, a.id!);
    });
    return { slug: g.slug };
  }

  app.route('GET /api/join/:token', async (ctx): Promise<GameInvitation> => {
    const g = await behind(ctx);
    const joined = await inside(ctx.actor, g);
    return {
      slug: g.slug,
      name: g.manifest.name,
      description: g.manifest.description,
      icon: g.icon,
      from: g.author,
      joined,
      full: !joined && (await count(g.slug)) >= MAX,
    };
  });
  app.route('POST /api/join/:token', async (ctx) => {
    ctx.require('game.join');
    return accept(ctx.actor, await behind(ctx), ctx.params.token);
  });
  app.route(
    'POST /api/join/:token/guest',
    async (ctx) => {
      const guests = app.services.find(GUEST_PLAYERS);
      if (!guests) throw gone();
      const o = body<JoinAsGuest>(await ctx.body());
      const g = await behind(ctx);
      if (g.private && (await count(g.slug)) >= MAX) throw full();
      return guests.admit(ctx, o.name, o.terms, async (guest) =>
        accept(guest, g, ctx.params.token),
      );
    },
    { bodyBytes: 2048 },
  );

  /** Summaries of those private games among `slugs` that `actor` can reach. */
  async function reachable(actor: Actor, slugs: readonly string[]): Promise<GameSummary[]> {
    const out: GameSummary[] = [];
    for (const slug of slugs) {
      const g = await app.catalog.get(slug);
      if (!g?.private) continue;
      const { frame: _, rules: __, guide: ___, ...seen } = await seenBy(app, actor, g);
      if (can(actor, 'game.view', seen)) out.push(seen);
    }
    return out;
  }

  app.route('GET /api/shared', async ({ actor }): Promise<GameSummary[]> => {
    if (!actor.id) return [];
    const made = actor.maker ? await publishing.games(actor.id) : [];
    const own = made.flatMap((g) => (g.slug && g.listed === false ? [g.slug] : []));
    const theirs = (
      await store.all<{ game: string }>(
        'SELECT game FROM review_players WHERE player = ? AND removed = 0 ORDER BY at DESC LIMIT ?',
        actor.id,
        BUDGET.review.shared,
      )
    ).map((r) => r.game);
    const shared = [...theirs, ...own].slice(0, BUDGET.review.shared);
    const listed = await listings.listedAtAll(shared);
    // The home page shows these, so games a moderator took away stay out for everyone.
    const games = await reachable(
      actor,
      shared.filter((s) => !listed.has(s)),
    );
    return games.filter((g) => !g.unlisted && !g.hidden);
  });
  app.route(
    'GET /api/unlisted',
    async ({ actor }): Promise<GameSummary[]> => reachable(actor, await listings.unlisted()),
    { allow: 'moderate' },
  );
  app.route('POST /api/shared/:slug/leave', async ({ actor, params }) => {
    if (!actor.id) throw new HttpError(401, 'Sign in first');
    await store.tx(async () => {
      if (await admitted(params.slug, actor.id!)) await drop(params.slug, actor.id!);
    });
    return { ok: true };
  });

  return { count };
}
