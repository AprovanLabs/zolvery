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
import { MATCHES } from '../matches/service';
import { body, gameFor } from '../matches/shared';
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
  const apart = (a: string, b: string) => !!blocks()?.apart(a, b);
  const losers: ((slug: string) => void)[] = [];
  const lost = (slug: string) => {
    for (const l of losers) l(slug);
  };
  const limit = limiter(BUDGET.review.invitesPerMinute, 60_000);
  const looks = app.clientLimit(60, 60_000);

  const row = (game: string, player: string) =>
    store.get<{ removed: number }>(
      'SELECT removed FROM review_players WHERE game = ? AND player = ?',
      game,
      player,
    );
  const rows = (game: string) =>
    store.all<{ player: string; at: number }>(
      'SELECT player, at FROM review_players WHERE game = ? AND removed = 0 ORDER BY at, player',
      game,
    );
  const count = (game: string) =>
    store.get<{ n: number }>(
      'SELECT COUNT(*) AS n FROM review_players WHERE game = ? AND removed = 0',
      game,
    )!.n;
  const invited = (game: string, player: string) => row(game, player)?.removed === 0;
  /** Invitations wait while a moderator keeps the game unlisted. */
  const admitted = (game: string, player: string) =>
    !listings.withheld(game) && invited(game, player);
  const add = (game: string, owner: string, player: string) =>
    store.run(
      `INSERT INTO review_players (game, player, owner, at) VALUES (?, ?, ?, ?)
       ON CONFLICT (game, player) DO UPDATE SET owner = excluded.owner, at = excluded.at, removed = 0`,
      game,
      player,
      owner,
      Date.now(),
    );
  const drop = (game: string, player: string) => {
    if (store.run('DELETE FROM review_players WHERE game = ? AND player = ?', game, player).changes)
      lost(game);
  };
  const forget = (game: string) => {
    store.run('DELETE FROM review_links WHERE game = ?', game);
    store.run('DELETE FROM review_players WHERE game = ?', game);
  };
  const linkOf = (game: string) =>
    store.get<{ token: string }>('SELECT token FROM review_links WHERE game = ?', game)?.token ??
    null;

  /** The game as someone holding an invitation to it would reach it. */
  const offer = (g: { ownerId: string | null; hidden?: boolean }) => ({
    ownerId: g.ownerId,
    hidden: g.hidden,
    invited: true as const,
  });

  /** Whether `maker` may invite `player` directly. */
  const welcome = (g: { ownerId: string | null; hidden?: boolean }, player: string) => {
    const a = people.get(player);
    return (
      !!a &&
      player !== g.ownerId &&
      can({ ...a, terms: undefined }, 'game.join', offer(g)) &&
      !apart(g.ownerId!, player)
    );
  };
  const grantable = (slug: string, by: Actor, player: string) => {
    const g = publishing.game(slug);
    return (
      !!g &&
      g.slug === slug &&
      can(by, 'game.invite', g) &&
      count(slug) < MAX &&
      welcome(g, player) &&
      matches.partners(by.id!).includes(player)
    );
  };

  app.services.provide(ACCESS, {
    invited: admitted,
    players: (slug) => (listings.withheld(slug) ? [] : rows(slug).map((r) => r.player)),
    canGrant: grantable,
    grant: (slug, by, player) =>
      store.tx(() => {
        if (!grantable(slug, by, player)) return false;
        add(slug, by.id!, player);
        return true;
      }),
    onLose: (hook) => void losers.push(hook),
  });

  publishing.onRetire(forget);
  listings.onChange((slug, listed) => {
    if (!listed) lost(slug);
  });
  people.onDelete((id) => {
    store.run('DELETE FROM review_players WHERE player = ? OR owner = ?', id, id);
  });
  app.services.find(GUEST_PLAYERS)?.onMerge((guest, account) => {
    const held = store.all<{ game: string; owner: string }>(
      'SELECT game, owner FROM review_players WHERE player = ? AND removed = 0',
      guest,
    );
    for (const { game, owner } of held) {
      store.run('DELETE FROM review_players WHERE game = ? AND player = ?', game, guest);
      // A removal of the account itself stands.
      if (owner !== account && !row(game, account) && !apart(owner, account))
        add(game, owner, account);
      else if (!invited(game, account)) lost(game);
    }
  });
  app.onStart(() =>
    blocks()?.onBlock((viewer, player) => {
      const shared = store.all<{ game: string }>(
        `SELECT game FROM review_players WHERE removed = 0
         AND ((owner = ? AND player = ?) OR (owner = ? AND player = ?))`,
        viewer,
        player,
        player,
        viewer,
      );
      for (const { game } of shared) {
        store.run(
          'DELETE FROM review_players WHERE game = ? AND player IN (?, ?)',
          game,
          viewer,
          player,
        );
        lost(game);
      }
    }),
  );

  const partners = (g: GameDetail) =>
    matches
      .partners(g.ownerId!)
      .filter((id) => !invited(g.slug, id) && welcome(g, id))
      .slice(0, PARTNERS);

  function view(g: GameDetail): GameInvites {
    const list = rows(g.slug);
    const others = partners(g);
    const names = people.names([...list.map((r) => r.player), ...others]);
    return {
      link: linkOf(g.slug),
      players: list.map((r) => ({
        id: r.player,
        name: names.get(r.player) ?? 'Former player',
        at: r.at,
        ...(people.get(r.player)?.guest ? { guest: true as const } : {}),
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
    store.tx(() => {
      if (on) {
        store.run(
          `INSERT INTO review_links (game, token) VALUES (?, ?)
           ON CONFLICT (game) DO UPDATE SET token = excluded.token`,
          g.slug,
          randomBytes(18).toString('base64url'),
        );
        // The old link is dead, so nobody needs to be kept off it.
        store.run('DELETE FROM review_players WHERE game = ? AND removed = 1', g.slug);
      } else store.run('DELETE FROM review_links WHERE game = ?', g.slug);
    });
    return view(g);
  });
  app.route(`POST ${base}`, async (ctx) => {
    const g = await changing(ctx);
    const { player } = body<{ player: string }>(await ctx.body());
    if (typeof player !== 'string') throw new HttpError(400, 'Choose a player');
    store.tx(() => {
      if (invited(g.slug, player)) return;
      if (!partners(g).includes(player)) throw new HttpError(404, "You can't invite that player");
      if (count(g.slug) >= MAX) throw full();
      add(g.slug, g.ownerId!, player);
    });
    return view(g);
  });
  app.route(`POST ${base}/:player/remove`, async (ctx) => {
    const g = await changing(ctx);
    store.tx(() => {
      const { changes } = store.run(
        'UPDATE review_players SET removed = 1, at = ? WHERE game = ? AND player = ? AND removed = 0',
        Date.now(),
        g.slug,
        ctx.params.player,
      );
      if (!changes) return;
      store.run(
        `DELETE FROM review_players WHERE game = ? AND removed = 1 AND player NOT IN
         (SELECT player FROM review_players WHERE game = ? AND removed = 1 ORDER BY at DESC LIMIT ?)`,
        g.slug,
        g.slug,
        REMOVED,
      );
      lost(g.slug);
    });
    return view(g);
  });

  /** The game behind a link, for whoever holds it. */
  async function behind(ctx: Ctx): Promise<GameDetail> {
    looks(ctx.req);
    const slug = store.get<{ game: string }>(
      'SELECT game FROM review_links WHERE token = ?',
      ctx.params.token,
    )?.game;
    const g = slug ? await app.catalog.get(slug) : null;
    if (!g?.ownerId || g.hidden || g.unlisted) throw gone();
    const me = ctx.actor.id;
    if (me && (apart(g.ownerId, me) || row(g.slug, me)?.removed)) throw gone();
    return g;
  }
  const inside = (a: Actor, g: GameDetail) =>
    !g.private || (!!a.id && can(a, 'game.view', seenBy(app, a, g)));

  function accept(a: Actor, g: GameDetail, token: string): Joined {
    store.tx(() => {
      if (linkOf(g.slug) !== token || listings.withheld(g.slug)) throw gone();
      if (inside(a, g)) return;
      requireCan(a, 'game.join', offer(g));
      if (apart(g.ownerId!, a.id!) || row(g.slug, a.id!)?.removed) throw gone();
      if (count(g.slug) >= MAX) throw full();
      add(g.slug, g.ownerId!, a.id!);
    });
    return { slug: g.slug };
  }

  app.route('GET /api/join/:token', async (ctx): Promise<GameInvitation> => {
    const g = await behind(ctx);
    const joined = inside(ctx.actor, g);
    return {
      slug: g.slug,
      name: g.manifest.name,
      description: g.manifest.description,
      icon: g.icon,
      from: g.author,
      joined,
      full: !joined && count(g.slug) >= MAX,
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
      if (g.private && count(g.slug) >= MAX) throw full();
      return guests.admit(ctx, o.name, o.terms, async (guest) =>
        accept(guest, g, ctx.params.token),
      );
    },
    { bodyBytes: 2048 },
  );

  app.route('GET /api/shared', async ({ actor }): Promise<GameSummary[]> => {
    if (!actor.id) return [];
    const own = actor.maker
      ? publishing.games(actor.id).flatMap((g) => (g.slug && g.listed === false ? [g.slug] : []))
      : [];
    const theirs = store
      .all<{ game: string }>(
        'SELECT game FROM review_players WHERE player = ? AND removed = 0 ORDER BY at DESC LIMIT ?',
        actor.id,
        BUDGET.review.shared,
      )
      .map((r) => r.game);
    const away = can(actor, 'moderate')
      ? listings.unlisted()
      : actor.maker
        ? publishing.games(actor.id).flatMap((g) => (g.slug && g.unlisted ? [g.slug] : []))
        : [];
    const out: GameSummary[] = [];
    const shared = [...theirs, ...own].slice(0, BUDGET.review.shared);
    for (const slug of [...away, ...shared.filter((s) => listings.listedAt(s) === null)]) {
      const g = await app.catalog.get(slug);
      if (!g?.private) continue;
      const { frame: _, rules: __, guide: ___, ...seen } = seenBy(app, actor, g);
      if (can(actor, 'game.view', seen)) out.push(seen);
    }
    return out;
  });
  app.route('POST /api/shared/:slug/leave', ({ actor, params }) => {
    if (!actor.id) throw new HttpError(401, 'Sign in first');
    store.tx(() => {
      if (admitted(params.slug, actor.id!)) drop(params.slug, actor.id!);
    });
    return { ok: true };
  });

  return { count };
}
