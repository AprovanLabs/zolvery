import type { OpenTable, TableAction } from 'zolvery/platform';
import { defineFeature, PLAYERS } from '../core/app';
import { acceptSocket } from '../core/socket';
import { body, limiter } from '../matches/shared';
import { createTables, TABLES_SQL } from './service';

const ACTIONS: TableAction[] = [
  'join',
  'leave',
  'settings',
  'start',
  'rematch',
  'forfeit',
  'claim',
];

export default defineFeature({
  name: 'tables',
  after: ['auth', 'matches', 'moderation'],
  migrations: [TABLES_SQL],
  setup(app) {
    const tables = createTables(app);
    app.services.get(PLAYERS).onDelete((id) => tables.forget(id));
    const opens = limiter(20, 60_000);
    const acts = limiter(90, 60_000);
    const connects = limiter(40, 60_000);

    tables.sweep();
    const timer = setInterval(() => {
      try {
        tables.sweep();
      } catch (e) {
        console.error(e);
      }
    }, 3600_000).unref();
    app.onClose(() => {
      clearInterval(timer);
      tables.close();
    });

    app.route('GET /api/tables', ({ actor }) => tables.list(actor));
    app.route('POST /api/tables', async (ctx) => {
      ctx.require('table.join');
      const o = body<OpenTable>(await ctx.body());
      opens(ctx.actor.id!);
      return tables.open(ctx.actor, o.game, o.settings);
    });
    app.route('GET /api/tables/:id', ({ actor, params }) => tables.view(actor, params.id));
    for (const action of ACTIONS) {
      app.route(`POST /api/tables/:id/${action}`, async (ctx) => {
        ctx.require('table.join');
        const o = body<object>(await ctx.body());
        acts(ctx.actor.id!);
        return tables.act(ctx.actor, ctx.params.id, action, o);
      });
    }

    app.upgrade('/api/live', (req, raw, head, actor) => {
      const id = new URL(req.url ?? '/', app.config.origin).searchParams.get('table') ?? '';
      if (actor.id) connects(actor.id);
      if (!tables.admits(actor, id)) return void raw.destroy();
      let stop: (() => void) | undefined;
      const socket = acceptSocket(req, raw, head, {
        // Clients check that a quiet connection is still alive.
        message: (m) => m === 'ping' && socket?.send('pong'),
        closed: () => stop?.(),
      });
      if (socket) stop = tables.watch(actor, id, socket);
    });
  },
});
