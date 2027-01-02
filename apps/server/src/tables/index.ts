import type { IncomingMessage } from 'node:http';
import {
  type Actor,
  chatPreset,
  isPeerId,
  type JoinAsGuest,
  type OpenAsGuest,
  type OpenTable,
  type PeerAction,
  presetTable,
  type TableAction,
} from 'zolvery/platform';
import { billing, defineFeature, GUEST_PLAYERS, PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { clientOf, HttpError } from '../core/http';
import { limiter } from '../core/limit';
import { body, gameFor } from '../core/shared';
import { acceptSocket } from '../core/socket';
import { DEVICES_SQL } from './devices';
import { CHAT_OPENED, TABLES } from './events';
import { INVITES_SQL } from './invites';
import {
  CASUAL_TABLES_SQL,
  createTables,
  DROPPED_SQL,
  GUEST_HOSTS_SQL,
  GUEST_TABLES_SQL,
  INVITATION_SQL,
  MATCHED_SQL,
  PACE_SQL,
  TABLE_LIMITS,
  TABLES_SQL,
  TEAMS_SQL,
} from './service';

const ACTIONS: TableAction[] = [
  'join',
  'leave',
  'settings',
  'setup',
  'invite',
  'team',
  'start',
  'rematch',
  'forfeit',
  'claim',
  'remove',
];
const PEER_ACTIONS: PeerAction[] = [
  'claim',
  'signal',
  'commit',
  'answer',
  'drop',
  'report',
  'save',
  'proof',
  'confirm',
  'dispute',
];

export default defineFeature({
  name: 'tables',
  after: ['auth', 'matches', 'moderation'],
  migrations: [
    TABLES_SQL,
    CASUAL_TABLES_SQL,
    INVITES_SQL,
    GUEST_TABLES_SQL,
    PACE_SQL,
    GUEST_HOSTS_SQL,
    DEVICES_SQL,
    INVITATION_SQL,
    TEAMS_SQL,
    DROPPED_SQL,
    MATCHED_SQL,
  ],
  async setup(app) {
    const tables = await createTables(app);
    app.services.provide(TABLES, tables.service);
    app.services
      .get(PLAYERS)
      .onDelete(async (id) => tables.forget(id), { drain: (id) => tables.drain(id) });
    const opens = limiter(20, 60_000);
    const connects = limiter(40, 60_000);
    const invites = limiter(20, 10 * 60_000);
    const signals = limiter(600, 60_000);
    const guestConnects = app.clientLimit(40, 60_000);
    const guestHold = app.clientGauge(TABLE_LIMITS.guestSocketsPerClient);
    const guests = app.services.get(GUEST_PLAYERS);
    const guestSignals = app.clientLimit(BUDGET.guests.movesPerClient, 60_000);

    await tables.sweep();
    app.every(3600_000, async () => tables.sweep());
    app.onClose(async () => {
      await tables.close();
    });

    app.route('GET /api/tables', async ({ actor }) => tables.list(actor));
    const guestOpens = app.clientLimit(BUDGET.guests.opensPerClientHour, 3600_000);
    /** What to open, with a preset's choices filled in. */
    const asked = async (actor: Actor, o: Partial<OpenTable>): Promise<Partial<OpenTable>> => {
      if (o.preset === undefined) return o;
      if (o.preset !== 'chat') throw new HttpError(400, 'Unknown preset');
      const game = await gameFor(app, actor, o.game);
      const preset = chatPreset(game);
      if (!preset) throw new HttpError(400, "This game isn't offered in chat");
      try {
        return presetTable(game.slug, preset, o.players ?? preset.players);
      } catch (e) {
        throw new HttpError(400, (e as Error).message);
      }
    };
    const open = async (
      actor: Actor,
      o: Partial<OpenTable>,
      req?: IncomingMessage,
      chat = false,
    ) => {
      const t = await tables.open(
        actor,
        o.game,
        o.settings,
        o.casual,
        o.direct,
        o.pace,
        o.players,
        o.with,
        req && clientOf(req),
      );
      if (chat) app.services.find(CHAT_OPENED)?.(t);
      return t;
    };
    app.route('POST /api/tables', async (ctx) => {
      // The service checks the kind of table asked for.
      ctx.require('table.open', { casual: true, unhurried: true });
      const o = body<OpenTable>(await ctx.body());
      opens(ctx.actor.id!);
      if (ctx.actor.guest) guestOpens(ctx.req);
      return open(ctx.actor, await asked(ctx.actor, o), ctx.req, o.preset === 'chat');
    });
    app.route(
      'POST /api/tables/guest',
      async (ctx) => {
        const o = body<OpenAsGuest & OpenTable>(await ctx.body());
        const want = await asked(ctx.actor, o);
        await tables.expectsHost(ctx.actor, want);
        guestOpens(ctx.req);
        return guests.admit(
          ctx,
          o.name,
          o.terms,
          (guest) => open(guest, want, undefined, o.preset === 'chat'),
          true,
        );
      },
      { bodyBytes: 16 * 1024 },
    );
    app.route('GET /api/tables/:id/brief', ({ actor, params }) => tables.brief(actor, params.id));
    app.route('GET /api/tables/:id', ({ actor, params }) => tables.view(actor, params.id));
    app.route(
      'POST /api/tables/:id/guest',
      async (ctx) => {
        const o = body<JoinAsGuest>(await ctx.body());
        await tables.expectsGuest(ctx.actor, ctx.params.id);
        return guests.admit(ctx, o.name, o.terms, (guest) =>
          tables.act(guest, ctx.params.id, 'join', {}),
        );
      },
      { bodyBytes: 2048 },
    );
    // The service checks again against the table itself.
    const casual = { casual: true };
    for (const action of ACTIONS) {
      app.route(`POST /api/tables/:id/${action}`, async (ctx) => {
        // Walking away shares nothing, so it needs no terms.
        ctx.require(
          action === 'leave' || action === 'forfeit' ? 'table.leave' : 'table.join',
          casual,
        );
        const o = body<object>(await ctx.body());
        tables.pace(ctx.actor, ctx.req);
        if (action === 'invite') invites(ctx.actor.id!);
        return tables.act(ctx.actor, ctx.params.id, action, o, clientOf(ctx.req));
      });
    }

    app.route('GET /api/tables/:id/partners', ({ actor, params, req }) =>
      tables.partners(actor, params.id, clientOf(req)),
    );
    app.route('GET /api/table-invites', ({ actor }) => tables.invited(actor));
    app.route('POST /api/table-invites/:id/decline', async (ctx) => {
      ctx.require('table.leave');
      tables.pace(ctx.actor);
      await tables.decline(ctx.actor, ctx.params.id);
      return { ok: true };
    });
    for (const action of PEER_ACTIONS) {
      app.route(
        `POST /api/tables/:id/peer/${action}`,
        async (ctx) => {
          ctx.require('table.join', casual);
          signals(ctx.actor.id!);
          if (ctx.actor.guest) guestSignals(ctx.req);
          return tables.peer(ctx.actor, ctx.params.id, action, body<object>(await ctx.body()));
        },
        { bodyBytes: action === 'save' || action === 'report' ? BUDGET.bodyBytes : 64 * 1024 },
      );
    }

    app.upgrade('/api/live', async (req, raw, head, actor) => {
      const q = new URL(req.url ?? '/', app.config.origin).searchParams;
      const id = q.get('table') ?? '';
      const peer = q.get('peer');
      if (raw.destroyed) return;
      if (actor.id) connects(actor.id);
      if (!actor.id || actor.guest) guestConnects(req);
      if (!(await tables.admits(actor, id)) || raw.destroyed) return void raw.destroy();
      if (!actor.id || actor.guest) {
        const release = guestHold(req);
        if (!release) return void raw.destroy();
        raw.once('close', release);
      }
      let stop: (() => Promise<void>) | undefined;
      // Devices running a match alone may pass messages through the server.
      // Without plans, only real-time games have such matches.
      const plans = billing(app).enabled;
      const forwards = !!actor.id && isPeerId(peer);
      const socket = acceptSocket(req, raw, head, {
        room: forwards
          ? { bytes: BUDGET.devices.socketBytes, messages: BUDGET.devices.socketMessages }
          : undefined,
        message: (m) => {
          if (forwards && socket && m[0] === '{') return tables.forward(id, socket, m);
          // Clients check that a quiet connection is still alive.
          if (m === 'ping') socket?.send('pong');
          // And say when their page leaves sight or returns.
          else if (socket && (m === 'away' || m === 'back')) tables.look(id, socket, m === 'back');
        },
        closed: async () => stop?.(),
      });
      const valid = actor.id ? async () => (await app.identify(req)).id === actor.id : undefined;
      if (socket)
        stop = tables.watch(
          actor,
          id,
          socket,
          valid,
          isPeerId(peer) ? peer : undefined,
          forwards
            ? plans
              ? { shield: q.get('shield') === '1', relayOnly: q.get('relay') === '1' }
              : { relayOnly: q.get('relay') === '1', unplanned: true }
            : undefined,
        );
    });
  },
});
