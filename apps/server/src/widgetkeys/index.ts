// Keys that let one device's widgets reach its player's matches. Each belongs
// to one session and is stored only as a hash.
import { createHash, randomBytes } from 'node:crypto';
import {
  type Actor,
  type AskWidgetKey,
  can,
  isWidgetKey,
  WIDGET_CONTRACT,
  type WidgetKey,
} from 'zolvery/platform';
import { defineFeature, PLAYERS, SESSIONS } from '../core/app';
import { BUDGET } from '../core/config';
import { HttpError, requireCan } from '../core/http';
import { limiter } from '../core/limit';
import * as sequential from '../core/seq';
import { body, lookups } from '../core/shared';
import { inBatches, type Param } from '../core/store';
import { FLAGS_SERVICE } from '../flags/contract';
import { WIDGET_KEYS, type WidgetHolder } from './service';

const FLAG = 'zolvery-widget-matches';

interface Row {
  session: string;
  hash: string;
  player: string;
  created: number;
  expires: number;
  /** Where the key's widgets hear of changes. */
  push: string | null;
}

const hashOf = (s: string) => createHash('sha256').update(s).digest('base64url');
/** A name for a key that gives away nothing stored. */
const nameOf = (hash: string) => hashOf(`widget-key:${hash}`).slice(0, 22);
const refused = () => new HttpError(401, 'Open Zolvery to connect this widget');
const signedOut = () => new HttpError(401, 'Sign in first');

export default defineFeature({
  name: 'widgetkeys',
  after: ['auth', 'flags'],
  migrations: [
    `CREATE TABLE widget_keys (
       session TEXT PRIMARY KEY,
       hash TEXT NOT NULL UNIQUE,
       player TEXT NOT NULL,
       created INTEGER NOT NULL,
       expires INTEGER NOT NULL
     );
     CREATE INDEX widget_keys_player ON widget_keys(player, created);
     CREATE INDEX widget_keys_expires ON widget_keys(expires);`,
    'ALTER TABLE widget_keys ADD COLUMN push TEXT;',
  ],
  async setup(app) {
    const { store } = app;
    const L = BUDGET.widgetKeys;
    const players = app.services.get(PLAYERS);
    const sessions = app.services.get(SESSIONS);
    const flags = app.services.get(FLAGS_SERVICE);

    const on = (a: Actor) => flags.on(FLAG, flags.subject(a));
    const allows = (a: Actor) => on(a) && can(a, 'account.widget');

    const known = lookups<Row>(store, L.cached);
    const byHash = (hash: string) =>
      known.get(hash, () => store.get<Row>('SELECT * FROM widget_keys WHERE hash = ?', hash));
    const bySession = (session: string) =>
      store.get<Row>('SELECT * FROM widget_keys WHERE session = ?', session);
    /** Players whose keys keep somewhere to reach, so most moves cost no query. */
    const reached = new Set<string>();
    const recount = async (player: string) => {
      const any = await store.get(
        'SELECT 1 FROM widget_keys WHERE player = ? AND push IS NOT NULL LIMIT 1',
        player,
      );
      store.afterCommit(() => void (any ? reached.add(player) : reached.delete(player)));
    };
    for (const r of await store.all<{ player: string }>(
      'SELECT DISTINCT player FROM widget_keys WHERE push IS NOT NULL LIMIT ?',
      L.total,
    ))
      reached.add(r.player);
    const hashes = new WeakMap<WidgetHolder, string>();
    const moves = limiter(L.pushChangesPerHour, 3600_000);

    const drop = (where: string, ...params: Param[]) =>
      store.tx(async () => {
        const gone = await store.all<Row>(
          `DELETE FROM widget_keys WHERE ${where} RETURNING hash, player, push`,
          ...params,
        );
        for (const r of gone) known.drop(r.hash);
        for (const p of new Set(gone.flatMap((r) => (r.push === null ? [] : [r.player]))))
          await recount(p);
        return gone.length;
      });
    const setPush = (r: Pick<Row, 'hash' | 'player'>, to: string | null) =>
      store.tx(async () => {
        known.drop(r.hash);
        await store.run('UPDATE widget_keys SET push = ? WHERE hash = ?', to, r.hash);
        await recount(r.player);
      });
    const trim = (player: string, keep = '') =>
      drop(
        `player = ? AND session NOT IN
           (SELECT session FROM widget_keys WHERE player = ?
            ORDER BY CASE WHEN session = ? THEN 0 ELSE 1 END, created DESC, session LIMIT ?)`,
        player,
        player,
        keep,
        L.perPlayer,
      );

    players.onDelete(async (id) => void (await drop('player = ?', id)));
    players.onHide(async (id, hidden) => {
      if (hidden) await drop('player = ?', id);
    });
    sessions.onEnd(async (id) => void (await drop('session = ?', id)));
    sessions.onReplace(async (from, to, player) => {
      const r = await bySession(from);
      if (!r) return;
      known.drop(r.hash);
      const next = await sessions.holder(to, null);
      if (!next) return void (await drop('session = ?', from));
      await store.run(
        'UPDATE widget_keys SET session = ?, player = ?, expires = ? WHERE session = ?',
        to,
        player,
        Math.min(r.expires, next.expires),
        from,
      );
      if (r.push !== null) {
        await recount(r.player);
        await recount(player);
      }
      await trim(player, to);
    });

    /** Removes keys that expired or whose session ended silently. */
    async function sweep() {
      await inBatches(store, async (limit) =>
        drop(
          'session IN (SELECT session FROM widget_keys WHERE expires <= ? LIMIT ?)',
          Date.now(),
          limit,
        ),
      );
      const size = BUDGET.db.batchRows;
      for (let after = ''; ; ) {
        const page = await store.all<Row>(
          'SELECT session, hash, player FROM widget_keys WHERE session > ? ORDER BY session LIMIT ?',
          after,
          size,
        );
        const dead = await sequential.filter(
          page,
          async (r) => (await sessions.player(r.session)) !== r.player,
        );
        // A guest who signed in meanwhile keeps their key under a new session.
        if (dead.length)
          await drop(
            'hash IN (?) AND session IN (?)',
            dead.map((r) => r.hash),
            dead.map((r) => r.session),
          );
        if (page.length < size) return;
        after = page.at(-1)!.session;
      }
    }
    app.onStart(sweep);
    app.every(3600_000, sweep);

    app.services.provide(WIDGET_KEYS, {
      offered: () => flags.anyone(FLAG),
      everyone: () => flags.everyone(FLAG),
      async session(actor, req) {
        if (!allows(actor)) return null;
        const id = await sessions.of(req);
        return id ? { actor, id: nameOf(`session:${id}`) } : null;
      },
      async bearer(req) {
        const given = req.headers.authorization;
        if (given === undefined) return null;
        const key = /^Bearer (\S+)$/i.exec(given)?.[1];
        if (!isWidgetKey(key) || !flags.anyone(FLAG)) throw refused();
        const r = await byHash(hashOf(key));
        if (!r || r.expires <= Date.now()) throw refused();
        const s = await sessions.holder(r.session, req);
        if (!s || s.actor.id !== r.player || !allows(s.actor)) throw refused();
        const h = { actor: s.actor, id: nameOf(r.hash) };
        hashes.set(h, r.hash);
        return h;
      },
      async keep(h, to) {
        const hash = hashes.get(h);
        if (!hash) return false;
        const r = await byHash(hash);
        if (!r) return false;
        if (r.push === to) return true;
        moves(hash);
        return store.tx(async () => {
          const others = await store.all<Row>(
            'SELECT hash, player FROM widget_keys WHERE push = ? AND hash <> ?',
            to,
            hash,
          );
          for (const o of others) await setPush(o, null);
          await setPush(r, to);
          return true;
        });
      },
      reaches: (player) => reached.has(player) && flags.anyone(FLAG),
      async reach(player) {
        const rows = await store.all<Row>(
          'SELECT * FROM widget_keys WHERE player = ? AND push IS NOT NULL AND expires > ?',
          player,
          Date.now(),
        );
        let actor: Actor | null = null;
        const keys: { id: string; to: string }[] = [];
        for (const r of rows) {
          const s = await sessions.holder(r.session, null);
          if (!s || s.actor.id !== player || !allows(s.actor)) continue;
          actor = s.actor;
          keys.push({ id: nameOf(r.hash), to: r.push! });
        }
        return actor ? { actor, keys } : null;
      },
      async forget(player, { id, to }) {
        await store.tx(async () => {
          const rows = await store.all<Row>(
            'SELECT hash, player FROM widget_keys WHERE player = ? AND push = ?',
            player,
            to,
          );
          for (const r of rows) if (nameOf(r.hash) === id) await setPush(r, null);
        });
      },
    });

    const asks = limiter(L.asksPerMinute, 60_000);
    const adds = app.clientLimit(L.perClientHour, 3600_000);
    const count = async () =>
      (await store.get<{ n: number }>('SELECT count(*) AS n FROM widget_keys'))!.n;
    const full = () => new HttpError(503, "Widgets can't connect right now. Try again later.");

    app.route(
      `POST ${WIDGET_CONTRACT.keyPath}`,
      async (ctx): Promise<WidgetKey> => {
        ctx.require('account.widget');
        const me = ctx.actor.id!;
        const session = await sessions.of(ctx.req);
        if (!session) throw signedOut();
        asks(me);
        const { key } = body<AskWidgetKey>(await ctx.body());
        const held = isWidgetKey(key) ? hashOf(key) : null;
        const kept = (r: Row | undefined): WidgetKey | null =>
          r && r.hash === held && r.player === me && r.expires > Date.now()
            ? { key: key!, expires: r.expires }
            : null;

        const before = await bySession(session);
        const same = kept(before);
        if (same) return same;
        const most = ctx.actor.guest ? L.guestsBelow : L.total;
        if (!before) {
          adds(ctx.req);
          if ((await count()) >= most) await sweep();
          if ((await count()) >= most) throw full();
        }

        const fresh = randomBytes(32).toString('base64url');
        return store.tx(async () => {
          await store.guard('widget_keys');
          const s = await sessions.holder(session, ctx.req);
          if (!s || s.actor.id !== me) throw signedOut();
          requireCan(s.actor, 'account.widget');
          const now = await bySession(session);
          const again = kept(now);
          if (again) return again;
          if (!now && (await count()) >= most) throw full();
          const created = Date.now();
          // A guest's session grows as they play, so only an account's end is known.
          const expires = s.actor.guest
            ? created + L.lastsMs
            : Math.min(created + L.lastsMs, s.expires);
          await drop('session = ?', session);
          await store.run(
            'INSERT INTO widget_keys (session, hash, player, created, expires) VALUES (?, ?, ?, ?, ?)',
            session,
            hashOf(fresh),
            me,
            created,
            expires,
          );
          await trim(me, session);
          return { key: fresh, expires };
        });
      },
      { shown: on, bodyBytes: 1024 },
    );
  },
});
