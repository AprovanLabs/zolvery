import { isPeerId, type OpenTable, type PeerAction, type TableAction } from 'zolvery/platform';
import { defineFeature, PLAYERS } from '../core/app';
import { limiter } from '../core/limit';
import { acceptSocket } from '../core/socket';
import { body } from '../matches/shared';
import { INVITES_SQL } from './invites';
import { CASUAL_TABLES_SQL, createTables, TABLE_LIMITS, TABLES_SQL } from './service';

const ACTIONS: TableAction[] = [
  'join',
  'leave',
  'settings',
  'setup',
  'invite',
  'start',
  'rematch',
  'forfeit',
  'claim',
];
const PEER_ACTIONS: PeerAction[] = ['claim', 'signal', 'commit', 'answer', 'drop'];

export default defineFeature({
  name: 'tables',
  after: ['auth', 'matches', 'moderation'],
  migrations: [TABLES_SQL, CASUAL_TABLES_SQL, INVITES_SQL],
  setup(app) {
    const tables = createTables(app);
    app.services.get(PLAYERS).onDelete((id) => tables.forget(id));
    const opens = limiter(20, 60_000);
    const acts = limiter(90, 60_000);
    const connects = limiter(40, 60_000);
    const invites = limiter(20, 10 * 60_000);
    const signals = limiter(600, 60_000);
    const guestConnects = app.clientLimit(40, 60_000);
    const guestHold = app.clientGauge(TABLE_LIMITS.guestSocketsPerClient);

    tables.sweep();
    app.every(3600_000, () => tables.sweep());
    app.onClose(() => {
      tables.close();
    });

    app.route('GET /api/tables', ({ actor }) => tables.list(actor));
    app.route('POST /api/tables', async (ctx) => {
      ctx.require('table.join');
      const o = body<OpenTable>(await ctx.body());
      opens(ctx.actor.id!);
      return tables.open(ctx.actor, o.game, o.settings, o.casual, o.direct);
    });
    app.route('GET /api/tables/:id', ({ actor, params }) => tables.view(actor, params.id));
    for (const action of ACTIONS) {
      app.route(`POST /api/tables/:id/${action}`, async (ctx) => {
        // Walking away shares nothing, so it needs no terms.
        ctx.require(action === 'leave' || action === 'forfeit' ? 'table.leave' : 'table.join');
        const o = body<object>(await ctx.body());
        acts(ctx.actor.id!);
        if (action === 'invite') invites(ctx.actor.id!);
        return tables.act(ctx.actor, ctx.params.id, action, o);
      });
    }

    app.route('GET /api/tables/:id/partners', ({ actor, params }) =>
      tables.partners(actor, params.id),
    );
    app.route('GET /api/table-invites', ({ actor }) => tables.invited(actor));
    app.route('POST /api/table-invites/:id/decline', (ctx) => {
      ctx.require('table.leave');
      acts(ctx.actor.id!);
      tables.decline(ctx.actor, ctx.params.id);
      return { ok: true };
    });
    for (const action of PEER_ACTIONS) {
      app.route(
        `POST /api/tables/:id/peer/${action}`,
        async (ctx) => {
          ctx.require('table.join');
          signals(ctx.actor.id!);
          return tables.peer(ctx.actor, ctx.params.id, action, body<object>(await ctx.body()));
        },
        { bodyBytes: 64 * 1024 },
      );
    }

    app.upgrade('/api/live', (req, raw, head, actor) => {
      const q = new URL(req.url ?? '/', app.config.origin).searchParams;
      const id = q.get('table') ?? '';
      const peer = q.get('peer');
      if (actor.id) connects(actor.id);
      else guestConnects(req);
      if (!tables.admits(actor, id)) return void raw.destroy();
      if (!actor.id) {
        const release = guestHold(req);
        if (!release) return void raw.destroy();
        raw.once('close', release);
      }
      let stop: (() => void) | undefined;
      const socket = acceptSocket(req, raw, head, {
        // Clients check that a quiet connection is still alive.
        message: (m) => m === 'ping' && socket?.send('pong'),
        closed: () => stop?.(),
      });
      const valid = actor.id ? async () => (await app.identify(req)).id === actor.id : undefined;
      if (socket) stop = tables.watch(actor, id, socket, valid, isPeerId(peer) ? peer : undefined);
    });
  },
});
