// Tells players who are away what happened at their tables.
import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import {
  type Actor,
  APNS,
  can,
  clientText,
  FCM,
  type FlagClient,
  type HoldNotifications,
  isAppPlatform,
  type NotificationState,
  notificationTag,
  readClient,
  type SentNotifications,
  type Subscribe,
  tablePath,
  turnPath,
  UNKNOWN_CLIENT,
} from 'zolvery/platform';
import { BLOCKS, defineFeature, PLAYERS, SESSIONS } from '../core/app';
import { BUDGET } from '../core/config';
import { type Ctx, clientOf, HttpError, requireCan } from '../core/http';
import { limiter } from '../core/limit';
import * as sequential from '../core/seq';
import { body } from '../core/shared';
import { inBatches, type Param } from '../core/store';
import { PREVIEWS } from '../previews';
import { contact } from '../privacy';
import { TABLES, type TableEvent } from '../tables/events';
import { type News, newsOf, said, wordsFor } from './alerts';
import { apns, apnsKeys, loggedApns } from './apns';
import { fcm, fcmKeys } from './fcm';
import { briefly, lapses, linking } from './link';
import { outcomes, type Refusal, Refused, refusalOf } from './outcomes';
import {
  type Alert,
  type Delivery,
  type Device,
  NOTIFICATIONS,
  type Transport,
  type Word,
} from './service';
import { newSigner, type Signer, signer, webPush } from './webpush';

export { NOTIFICATIONS, type Transport } from './service';

interface Row extends Device {
  id: number;
  endpoint_hash: string;
  created: number;
  session: string;
  player: string;
  transport: string;
  failures: number;
  /** The client that turned it on or last asked about it. Null until one says. */
  client: string | null;
}

const DAY_S = 86_400;

/** The client a device belongs to. */
function clientAt(r: Row): FlagClient {
  const said = readClient(r.client);
  const app = r.transport === APNS ? 'ios' : r.transport === FCM ? 'android' : null;
  if (app) return said.platform === app ? said : { platform: app };
  return r.transport === 'web' ? said : UNKNOWN_CLIENT;
}

/**
 * What to remember of a device after `now` asked about it. Chrome and the Android app share
 * one device, so a device an app has used stays that app's. The build channel is always the
 * latest one the app named, so a device that moved to a store build loses it.
 */
function learned(was: string | null | undefined, now: FlagClient): string | null {
  const before = readClient(was);
  if (now.platform === 'other') return was ?? null;
  if (isAppPlatform(before.platform) && !isAppPlatform(now.platform)) return was!;
  if (before.platform !== now.platform || now.version) return clientText(now);
  if (before.channel === now.channel) return was!;
  return clientText(before.version ? { ...now, version: before.version } : now);
}
const small = { bodyBytes: 4096 };

/** Where push services can reach the operator. Apple refuses addresses on this machine. */
function subject(origin: string, raw?: string) {
  const c = contact(raw);
  if (c) return c.href;
  return origin.startsWith('https://') ? origin : 'mailto:zolvery@example.com';
}

/** Stands in for an endpoint in the unique index, since endpoints can be longer than keys may be. */
const hashOf = (endpoint: string) => createHash('sha256').update(endpoint).digest('base64url');

const allows = (hit: (k: string) => void, k: string) => {
  try {
    hit(k);
    return true;
  } catch {
    return false;
  }
};

/** Builds the feature. Tests replace web push and how FCM reaches Google. */
export function notificationsFeature(web?: Transport, google?: typeof fetch) {
  return defineFeature({
    name: 'notifications',
    after: ['auth', 'tables'],
    migrations: [
      `CREATE TABLE push_devices (
         session TEXT PRIMARY KEY,
         player TEXT NOT NULL,
         transport TEXT NOT NULL,
         endpoint TEXT NOT NULL,
         keys TEXT NOT NULL,
         created INTEGER NOT NULL,
         failures INTEGER NOT NULL DEFAULT 0,
         UNIQUE (transport, endpoint)
       );
       CREATE INDEX push_devices_player ON push_devices(player, created);
       CREATE TABLE push_keys (id INTEGER PRIMARY KEY CHECK (id = 1), jwk TEXT NOT NULL);`,
      // `id` keeps the order devices were added in. Setup fills in missing hashes.
      `CREATE TABLE push_devices_next (
         id INTEGER PRIMARY KEY,
         session TEXT NOT NULL UNIQUE,
         player TEXT NOT NULL,
         transport TEXT NOT NULL,
         endpoint TEXT NOT NULL,
         endpoint_hash TEXT,
         keys TEXT NOT NULL,
         created INTEGER NOT NULL,
         failures INTEGER NOT NULL DEFAULT 0,
         UNIQUE (transport, endpoint_hash)
       );
       INSERT INTO push_devices_next (session, player, transport, endpoint, keys, created, failures)
         SELECT session, player, transport, endpoint, keys, created, failures
         FROM push_devices ORDER BY created;
       DROP TABLE push_devices;
       ALTER TABLE push_devices_next RENAME TO push_devices;
       CREATE INDEX push_devices_player ON push_devices(player, created);`,
      // Which client the device belongs to, so news of a feature reaches only where it is offered.
      'ALTER TABLE push_devices ADD COLUMN client TEXT;',
      // Linked apps that may come back unasked. See `lapses()`.
      `CREATE TABLE push_lapsed (
         challenge TEXT PRIMARY KEY,
         player TEXT NOT NULL,
         at INTEGER NOT NULL
       );
       CREATE INDEX push_lapsed_player ON push_lapsed(player, at);
       CREATE INDEX push_lapsed_at ON push_lapsed(at);`,
    ],
    async setup(app) {
      const { store } = app;
      const { origin } = app.config;
      const L = BUDGET.notifications;
      const players = app.services.get(PLAYERS);
      const sessions = app.services.get(SESSIONS);
      const tables = app.services.get(TABLES);
      const sub = subject(origin, app.config.env.PRIVACY_CONTACT);
      const tally = outcomes(L.logMs);

      // The signing key is made once and kept, since changing it strands every browser.
      let made: Promise<Signer> | undefined;
      const load = async () => {
        const read = async () =>
          (await store.get<{ jwk: string }>('SELECT jwk FROM push_keys'))?.jwk;
        let jwk = await read();
        if (!jwk) {
          await store.run(
            'INSERT INTO push_keys (id, jwk) VALUES (1, ?) ON CONFLICT DO NOTHING',
            newSigner(),
          );
          jwk = (await read())!;
        }
        return signer(jwk, sub);
      };
      const keys = () => {
        made ??= load().catch((e) => {
          made = undefined;
          throw e;
        });
        return made;
      };
      const transports = new Map<string, Transport>([
        ['web', web ?? webPush({ signer: keys, origin })],
      ]);
      const apple = apnsKeys(app.config.env);
      if (apple) transports.set(APNS, apns({ keys: apple }));
      else if (app.config.dev && !web) transports.set(APNS, loggedApns());
      const firebase = fcmKeys(app.config.env);
      if (firebase) transports.set(FCM, fcm({ keys: firebase, post: google }));

      await inBatches(store, async (limit) => {
        const rows = await store.all<Row>(
          'SELECT id, endpoint FROM push_devices WHERE endpoint_hash IS NULL LIMIT ?',
          limit,
        );
        for (const r of rows)
          await store.run(
            'UPDATE push_devices SET endpoint_hash = ? WHERE id = ?',
            hashOf(r.endpoint),
            r.id,
          );
        return rows.length;
      });

      const lapsed = lapses(store);
      /** Removes devices their player didn't turn off. A linked app may come back. */
      const lapse = (where: string, ...params: Param[]) =>
        store.tx(async () => {
          const gone = await store.all<Row>(
            `DELETE FROM push_devices WHERE ${where} RETURNING player, transport, keys`,
            ...params,
          );
          await lapsed.keep(gone.filter((r) => r.transport === FCM));
        });
      const forget = (session: string) => lapse('session = ?', session);
      // Late answers touch only the device they were for. SQLite may reuse an `id`.
      const same = 'id = ? AND session = ? AND endpoint_hash = ? AND created = ?';
      const which = (r: Row) => [r.id, r.session, r.endpoint_hash, r.created];
      const drop = (r: Row) => lapse(same, ...which(r));
      const trim = (player: string) =>
        lapse(
          `player = ? AND id NOT IN
             (SELECT id FROM push_devices WHERE player = ? ORDER BY created DESC, id DESC LIMIT ?)`,
          player,
          player,
          L.perPlayer,
        );
      const alive = async (r: Row) => (await sessions.player(r.session)) === r.player;
      const live = async (r: Row) => {
        if (await alive(r)) return true;
        await drop(r);
        return false;
      };
      const devices = async (player: string) =>
        await sequential.filter(
          await store.all<Row>(
            'SELECT * FROM push_devices WHERE player = ? ORDER BY created, id',
            player,
          ),
          live,
        );
      const sweep = async () => {
        const size = BUDGET.db.batchRows;
        for (let after = 0; ; ) {
          const page = await store.all<Row>(
            'SELECT id, session, player FROM push_devices WHERE id > ? ORDER BY id LIMIT ?',
            after,
            size,
          );
          const dead = await sequential.filter(page, async (r) => !(await alive(r)));
          // A guest who signed in meanwhile keeps their device under a new session.
          if (dead.length)
            await lapse(
              'id IN (?) AND session IN (?)',
              dead.map((r) => r.id),
              dead.map((r) => r.session),
            );
          if (page.length < size) break;
          after = page.at(-1)!.id;
        }
        await lapsed.sweep();
      };

      players.onDelete(async (id) => {
        await store.run('DELETE FROM push_devices WHERE player = ?', id);
        await lapsed.forgetAll(id);
      });
      players.onHide(async (id, hidden) => {
        if (hidden) await lapse('player = ?', id);
      });
      sessions.onEnd(forget);
      sessions.onReplace(async (from, to, player) => {
        await store.run(
          'UPDATE push_devices SET session = ?, player = ? WHERE session = ?',
          to,
          player,
          from,
        );
        await trim(player);
      });
      app.onStart(sweep);
      app.every(3600_000, sweep);

      // Delivering.

      const perPlayer = limiter(L.perPlayerHour, 3600_000);
      const overall = limiter(L.perMinute, 60_000);
      const waiting = new Map<string, { news: News | Word; timer: NodeJS.Timeout }>();
      const holds = briefly<true>(L.holds);
      /** Confirmations that came before the news they cover. Null covers everyone. */
      const told = briefly<Set<string> | null>(L.holds);
      const queue: (() => Promise<void>)[] = [];
      const retries = new Set<NodeJS.Timeout>();
      let busy = 0;
      let closed = false;
      let idlers: (() => void)[] = [];

      const settle = () => {
        if (waiting.size || queue.length || busy || retries.size) return;
        for (const fn of idlers) fn();
        idlers = [];
      };
      const pump = () => {
        while (busy < L.inFlight && queue.length) {
          const job = queue.shift()!;
          busy++;
          job()
            .catch((e) => console.error(e))
            .finally(() => {
              busy--;
              pump();
            });
        }
        settle();
      };
      const enqueue = (job: () => Promise<void>) => {
        if (closed || queue.length >= L.waiting) return;
        queue.push(job);
        pump();
      };

      async function deliver(r: Row, alert: Alert, again = false) {
        const via = transports.get(r.transport);
        if (!via) return;
        let out: Delivery;
        try {
          out = await via.send(r, alert);
        } catch {
          out = 'retry';
        }
        if (closed) return;
        if (out === 'sent') {
          tally.count(`sent.${r.transport}`);
          if (r.failures || again)
            await store.run(`UPDATE push_devices SET failures = 0 WHERE ${same}`, ...which(r));
        } else if (out === 'gone') {
          tally.count(`gone.${r.transport}`);
          await drop(r);
        } else if (out === 'retry' && !again) {
          const held = await store.get(`SELECT 1 FROM push_devices WHERE ${same}`, ...which(r));
          if (!held || closed || retries.size >= L.waiting) return;
          const timer = setTimeout(() => {
            retries.delete(timer);
            enqueue(async () => {
              if (
                (await live(r)) &&
                (await store.get(`SELECT 1 FROM push_devices WHERE ${same}`, ...which(r))) &&
                !(alert.table && tables.here(alert.table, r.player))
              )
                await deliver(r, alert, true);
            });
            settle();
          }, L.retryMs).unref();
          retries.add(timer);
        } else {
          tally.count(`undelivered.${r.transport}`);
          await store.tx(async () => {
            await store.run(
              `UPDATE push_devices SET failures = failures + 1 WHERE ${same}`,
              ...which(r),
            );
            await lapse(`${same} AND failures >= ?`, ...which(r), L.failures);
          });
        }
      }

      /** Who may hear `n` now, and on which devices. */
      async function audience(n: { to: string; by?: string | null; kind: string }) {
        const actor = await players.get(n.to);
        if (!actor || !can(actor, 'account.notify')) return null;
        if (n.by && (await app.services.find(BLOCKS)?.apart(n.to, n.by))) return null;
        const to = await devices(n.to);
        if (to.length) return { actor, to };
        tally.count(`no_device.${n.kind}`);
        return null;
      }
      const badge = async (actor: Actor) =>
        (await tables.list(actor)).filter((s) => s.myTurn).length;

      async function pass(w: Word) {
        const heard = await audience(w);
        if (!heard) return;
        const to = w.reaches
          ? heard.to.filter((r) => w.reaches!(heard.actor, clientAt(r)))
          : heard.to;
        if (!to.length) return;
        const words = await w.words(heard.actor);
        if (!words || closed) return;
        if (!allows(perPlayer, w.to) || !allows(overall, 'all')) return;
        const alert: Alert = {
          kind: w.kind,
          ...said(words.title, words.body),
          url: origin + w.path,
          tag: w.tag,
          badge: await badge(heard.actor),
          ttl: w.ttl ?? DAY_S,
        };
        const kept: Alert = w.webOnly ? { ...alert, webOnly: true } : alert;
        // An app's device that got this far is in an internal build the feature reaches.
        const alertFor = (r: Row) =>
          w.reaches && isAppPlatform(clientAt(r).platform) ? alert : kept;
        if (closed) return;
        await Promise.all(to.map((r) => deliver(r, alertFor(r))));
      }

      async function send(n: News) {
        if (tables.here(n.table, n.to)) return;
        const heard = await audience(n);
        if (!heard) return;
        const { actor, to } = heard;
        const t = await tables.brief(actor, n.table);
        const words = t && wordsFor(n, t);
        if (!t || !words || closed) return;
        if (!allows(perPlayer, n.to) || !allows(overall, 'all')) return;
        const path = t.match ? turnPath(t.id, t.match.id, t.match.seq) : tablePath(t.id);
        const url = origin + path;
        const alert: Alert = {
          kind: n.kind,
          table: t.id,
          ...words,
          url,
          tag: notificationTag(t.id),
          badge: await badge(actor),
          ttl: t.pace === 'unhurried' ? DAY_S : 1800,
        };
        if (t.match) {
          // The same picture a link preview shows, drawn from the spectator's view.
          const p = await app.services
            .find(PREVIEWS)
            ?.of(new URL(url))
            .catch(() => null);
          if (p?.kind === 'table' && new URL(p.image.url).pathname.startsWith('/preview/table/'))
            alert.image = p.image.url;
        }
        if (closed || tables.here(t.id, n.to)) return;
        await Promise.all(to.map((r) => deliver(r, alert)));
      }

      const pair = (table: string, who: string) => `${table} ${who}`;
      const cancel = (k: string) => {
        clearTimeout(waiting.get(k)?.timer);
        waiting.delete(k);
      };
      const later = (k: string, news: News | Word, ms: number) => {
        cancel(k);
        if (closed) return;
        const timer = setTimeout(() => {
          waiting.delete(k);
          enqueue(() => ('table' in news ? send(news) : pass(news)));
          settle();
        }, ms).unref();
        waiting.set(k, { news, timer });
      };

      async function hear(e: TableEvent) {
        const news = closed ? [] : newsOf(e);
        if (!news.length) return;
        const reachable = new Set(
          (
            await store.all<{ player: string }>(
              'SELECT DISTINCT player FROM push_devices WHERE player IN (?)',
              [...new Set(news.map((n) => n.to))],
            )
          ).map((r) => r.player),
        );
        if (closed) return;
        for (const n of news) {
          const cause = n.by ? pair(n.table, n.by) : '';
          if (!reachable.has(n.to)) {
            // Only news that would have gone out counts as missed.
            if (
              !tables.here(n.table, n.to) &&
              !(cause && (holds.get(cause) || told.get(cause) !== undefined))
            )
              tally.count(`no_device.${n.kind}`);
            continue;
          }
          const k = pair(n.table, n.to);
          const covered = cause ? told.get(cause) : undefined;
          if (covered === null || covered?.has(n.to)) {
            cancel(k);
            continue;
          }
          if (!waiting.has(k) && waiting.size >= L.waiting) continue;
          later(k, n, cause && holds.get(cause) ? L.holdMs : L.waitMs);
        }
      }
      const stop = tables.on(hear);
      app.onClose(() => {
        closed = true;
        stop();
        for (const k of [...waiting.keys()]) cancel(k);
        for (const timer of retries) clearTimeout(timer);
        retries.clear();
        queue.length = 0;
        for (const via of transports.values()) via.close?.();
        tally.flush();
        settle();
      });
      app.services.provide(NOTIFICATIONS, {
        tell(w) {
          const k = pair(` ${w.tag}`, w.to);
          if (!waiting.has(k) && waiting.size >= L.waiting) return;
          later(k, w, L.waitMs);
        },
        carry(name, transport) {
          if (transports.has(name)) throw new Error(`Transport ${name} exists`);
          transports.set(name, transport);
        },
        transport: (name) => transports.get(name),
        idle: async () => {
          await tables.told();
          await new Promise<void>((done) => {
            idlers.push(done);
            settle();
          });
        },
      });

      // Choosing.

      const changes = limiter(L.changesPerMinute, 60_000);
      const adds = app.clientLimit(L.perClientHour, 3600_000);
      const mine = async (ctx: Ctx) => {
        ctx.require('account.notify');
        const session = await sessions.of(ctx.req);
        if (!session) throw new HttpError(401, 'Sign in first');
        return session;
      };
      const of = (session: string) =>
        store.get<Row>('SELECT * FROM push_devices WHERE session = ?', session);
      const state = async (session: string): Promise<NotificationState> => {
        const key = (await keys()).publicKey;
        // A device this server can no longer reach counts as off, so its client moves on.
        const held = (await of(session))?.transport;
        const via = held === FCM && !firebase ? undefined : held;
        return {
          key,
          on: !!via,
          transports: [...transports.keys()],
          ...(via ? { transport: via } : {}),
        };
      };
      const counted = async <T>(work: (step: { why: Refusal }) => Promise<T>) => {
        const step: { why: Refusal } = { why: 'error' };
        try {
          return await work(step);
        } catch (e) {
          tally.count(`rejected.${refusalOf(e, step.why)}`);
          throw e;
        }
      };

      app.route('GET /api/notifications', async (ctx) => {
        const session = await mine(ctx);
        const held = await of(session);
        if (held) await learn(held, clientOf(ctx.req));
        return state(session);
      });
      async function learn(held: Row, now: FlagClient) {
        const client = learned(held.client, now);
        if (client !== held.client)
          await store.run(
            `UPDATE push_devices SET client = ? WHERE ${same}`,
            client,
            ...which(held),
          );
      }
      /** `step.why` names the reason should the step under way refuse. */
      async function register(ctx: Ctx, step: { why: Refusal }) {
        const session = await mine(ctx);
        const me = ctx.actor.id!;
        step.why = 'limited';
        changes(me);
        step.why = 'body';
        const o = body<Subscribe>(await ctx.body());
        const name = o.transport ?? 'web';
        const via = typeof name === 'string' && name !== FCM ? transports.get(name) : undefined;
        if (!via) throw new Refused('transport', 400, "That kind of notification isn't available");
        step.why = 'device';
        const d = via.accept(o);
        step.why = 'error';
        return add(ctx.req, ctx.actor, session, name, d, step);
      }
      async function add(
        req: IncomingMessage,
        actor: Actor,
        session: string,
        name: string,
        d: Device,
        step: { why: Refusal },
        from = clientOf(req),
      ) {
        const me = actor.id!;
        const signedIn = async () => {
          if ((await sessions.player(session)) !== me) throw new HttpError(401, 'Sign in first');
        };
        await signedIn();
        const count = async () =>
          (await store.get<{ n: number }>('SELECT count(*) AS n FROM push_devices'))!.n;
        const full = () =>
          new Refused('full', 503, "Notifications can't be turned on right now. Try again later.");
        const most = actor.guest ? L.guestsBelow : L.total;
        const hash = hashOf(d.endpoint);
        const known = await store.get<Row>(
          'SELECT * FROM push_devices WHERE transport = ? AND endpoint_hash = ?',
          name,
          hash,
        );
        const adding = known?.session !== session;
        if (adding) {
          step.why = 'client_limited';
          adds(req);
          step.why = 'error';
          if ((await count()) >= most) await sweep();
          if ((await count()) >= most) throw full();
        }
        await store.tx(async () => {
          await store.guard('push_devices');
          await signedIn();
          const a = await players.get(me);
          if (!a) throw new HttpError(401, 'Sign in first');
          requireCan(a, 'account.notify');
          if (adding && (await count()) >= most) throw full();
          // A device belongs to whoever turned notifications on there last.
          await lapse('session = ? OR (transport = ? AND endpoint_hash = ?)', session, name, hash);
          await store.run(
            'INSERT INTO push_devices (session, player, transport, endpoint, endpoint_hash, keys, created, client) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            session,
            me,
            name,
            d.endpoint,
            hash,
            d.keys,
            Date.now(),
            learned(known?.client, from),
          );
          await trim(me);
          if (name === FCM) await lapsed.forget(d);
        });
        tally.count(`${adding ? 'registered' : 'renewed'}.${name}`);
        return state(session);
      }
      app.route('POST /api/notifications', (ctx) => counted((step) => register(ctx, step)), small);
      const links =
        firebase &&
        linking(app, {
          name: FCM,
          via: transports.get(FCM)!,
          client: firebase.client,
          lapsed,
          mine,
          changes,
          counted,
          of,
          async at(endpoint) {
            const r = await store.get<Row>(
              'SELECT * FROM push_devices WHERE transport = ? AND endpoint_hash = ?',
              FCM,
              hashOf(endpoint),
            );
            return r && (await live(r)) ? r : undefined;
          },
          add: (req, actor, session, d, step, from) => add(req, actor, session, FCM, d, step, from),
          learn: (d, from) => learn(d as Row, from),
          async drop(d) {
            await store.run(`DELETE FROM push_devices WHERE ${same}`, ...which(d as Row));
            tally.count('turned_off');
          },
        });
      app.route(
        'POST /api/notifications/off',
        async (ctx): Promise<NotificationState> => {
          ctx.require('account.edit', { ownerId: ctx.actor.id });
          const session = await sessions.of(ctx.req);
          if (!session) throw new HttpError(401, 'Sign in first');
          changes(ctx.actor.id!);
          await ctx.body();
          links?.off(session);
          const { changes: gone } = await store.run(
            'DELETE FROM push_devices WHERE session = ?',
            session,
          );
          if (gone) tally.count('turned_off');
          return state(session);
        },
        small,
      );

      /** The caller's place at the table named in a request. */
      async function at(ctx: Ctx) {
        await mine(ctx);
        const me = ctx.actor.id!;
        changes(me);
        const o = body<SentNotifications & HoldNotifications>(await ctx.body());
        const t = typeof o.table === 'string' ? await tables.brief(ctx.actor, o.table) : null;
        if (!t?.players.some((p) => p.id === me)) throw new HttpError(404, 'Not found');
        const caused = [...waiting].filter(
          ([, w]) => 'table' in w.news && w.news.table === t.id && w.news.by === me,
        );
        return { o, cause: pair(t.id, me), caused };
      }
      app.route(
        'POST /api/notifications/hold',
        async (ctx) => {
          const { cause, caused } = await at(ctx);
          told.drop(cause);
          holds.set(cause, true, L.holdMs);
          for (const [k, w] of caused) later(k, w.news, L.holdMs);
          return { ok: true };
        },
        small,
      );
      app.route(
        'POST /api/notifications/sent',
        async (ctx) => {
          const { o, cause, caused } = await at(ctx);
          if (
            o.players !== undefined &&
            !(Array.isArray(o.players) && o.players.every((p) => typeof p === 'string'))
          )
            throw new HttpError(400, 'List the players who heard');
          const only = o.players ? new Set(o.players) : null;
          const held = holds.get(cause);
          holds.drop(cause);
          for (const [k, w] of caused) {
            if (!only || only.has(w.news.to)) cancel(k);
            else later(k, w.news, L.waitMs);
          }
          // News of a move can trail behind its confirmation.
          if (held && !caused.length) told.set(cause, only, 2000);
          settle();
          return { ok: true };
        },
        small,
      );
    },
  });
}

export default notificationsFeature();
