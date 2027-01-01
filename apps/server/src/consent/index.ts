// Acts when a parent withdraws consent for a child's use of the iPhone app.
// Every install is linked to the players who use it, so a link says nothing
// about age. Ages are checked on the device and never reach the server.
import {
  IOS_APP_ID,
  IOS_BUNDLE,
  type LinkedInstall,
  type LinkInstall,
  SUSPENDED_DAYS,
  type Suspensions,
  suspendedUntil,
} from 'zolvery/platform';
import { defineFeature, GUEST_PLAYERS, PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { HttpError, requireCan } from '../core/http';
import { limiter } from '../core/limit';
import { body, serializer } from '../core/shared';
import { inBatches } from '../core/store';
import { ALERTS } from '../moderation/alerts';
import { APPLE_ROOT, appleVerifier, type Trust, Unverified } from './apple';

const DAY = 86_400_000;
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** Suspensions made at or before this are due for deletion. */
const cutoff = () => Date.now() - suspendedUntil(0);

/** Builds the feature. Tests supply roots of their own. */
export function consentFeature(trust?: Partial<Trust>) {
  return defineFeature({
    name: 'consent',
    after: ['auth'],
    migrations: [
      `CREATE TABLE app_installs (
         environment TEXT NOT NULL,
         install TEXT NOT NULL,
         player TEXT NOT NULL,
         at INTEGER NOT NULL,
         PRIMARY KEY (environment, install, player)
       );
       CREATE INDEX app_installs_player ON app_installs(player, at);
       CREATE TABLE app_store_notices (id TEXT PRIMARY KEY, at INTEGER NOT NULL);
       CREATE INDEX app_store_notices_at ON app_store_notices(at);`,
    ],
    setup(app) {
      const { store } = app;
      const L = BUDGET.consent;
      const players = app.services.get(PLAYERS);
      const guests = app.services.get(GUEST_PLAYERS);
      const apple = appleVerifier({
        roots: [APPLE_ROOT],
        bundle: IOS_BUNDLE,
        appId: IOS_APP_ID,
        unsigned: app.config.dev,
        ...trust,
      });
      const verified = <T>(read: () => T, log = false): T => {
        try {
          return read();
        } catch (e) {
          if (!(e instanceof Unverified)) throw e;
          if (log) console.warn(`Refused an App Store notification: ${e.message}`);
          throw new HttpError(400, "That isn't valid App Store data for this app");
        }
      };

      /** Keeps the newest links of one player, or of one install. */
      const trim = async (player: string, environment: string, install: string) => {
        await store.run(
          `DELETE FROM app_installs WHERE player = ? AND NOT EXISTS (
             SELECT 1 FROM (SELECT environment, install FROM app_installs WHERE player = ?
               ORDER BY at DESC, environment, install LIMIT ?) AS kept
             WHERE kept.environment = app_installs.environment AND kept.install = app_installs.install)`,
          player,
          player,
          L.perPlayer,
        );
        await store.run(
          `DELETE FROM app_installs WHERE environment = ? AND install = ? AND player NOT IN (
             SELECT player FROM app_installs WHERE environment = ? AND install = ?
             ORDER BY at DESC, player LIMIT ?)`,
          environment,
          install,
          environment,
          install,
          L.perInstall,
        );
      };

      players.onDelete(async (id) => {
        await store.run('DELETE FROM app_installs WHERE player = ?', id);
      });
      guests.onMerge(async (guest, account) => {
        const moved = await store.all<{ environment: string; install: string; at: number }>(
          'SELECT environment, install, at FROM app_installs WHERE player = ?',
          guest,
        );
        await store.run('DELETE FROM app_installs WHERE player = ?', guest);
        for (const m of moved) {
          await store.run(
            `INSERT INTO app_installs (environment, install, player, at) VALUES (?, ?, ?, ?)
             ON CONFLICT DO NOTHING`,
            m.environment,
            m.install,
            account,
            m.at,
          );
          await trim(account, m.environment, m.install);
        }
      });

      const sweep = () =>
        inBatches(
          store,
          async (limit) =>
            (
              await store.run(
                `DELETE FROM app_store_notices WHERE id IN
                   (SELECT id FROM app_store_notices WHERE at < ? LIMIT ?)`,
                Date.now() - L.noticeMs,
                limit,
              )
            ).changes,
        );
      let suspendedNews = () => {};
      let heldNews = () => {};
      app.onStart(() => {
        const alerts = app.services.find(ALERTS);
        if (!alerts) return;
        suspendedNews = alerts.watch({
          topic: 'suspensions',
          async news(through) {
            const all = await players.suspended(L.listed);
            const fresh = all.filter((s) => s.at > through);
            if (!fresh.length) return null;
            const guests = fresh.filter((s) => s.guest).length;
            const accounts = fresh.length - guests;
            const who = [
              accounts && count(accounts, 'account'),
              guests && count(guests, 'guest'),
            ].filter(Boolean);
            return {
              through: Math.max(...fresh.map((s) => s.at)),
              subject: `${count(fresh.length, 'player')} suspended on Zolvery after withdrawn consent`,
              lines: [
                `A parent withdrew consent for the iPhone app, and ${who.join(' and ')} ${fresh.length === 1 ? 'was' : 'were'} suspended.`,
                `Suspended accounts are deleted after ${SUSPENDED_DAYS} days unless a moderator restores access.`,
                'Everyone who signed in on the same device is suspended, which can include a parent or sibling.',
              ],
            };
          },
        });
        heldNews = alerts.watch({
          topic: 'held-deletions',
          async news(through) {
            const held = await players.heldSuspensions(cutoff());
            if (!held) return null;
            // Once when the hold begins, then once a day while it lasts.
            const mark = held.since + Math.floor((Date.now() - held.since) / DAY) * DAY;
            if (mark <= through) return null;
            return {
              through: mark,
              subject: `Deletion of ${count(held.count, 'suspended account')} on hold on Zolvery`,
              lines: [
                `${count(held.count, 'suspended account')} ${held.count === 1 ? 'is' : 'are'} due for deletion.`,
                `That would pass the limit of ${L.removalsPerDay} automatic deletions in 24 hours, so deletion is on hold.`,
                'Restore any accounts suspended by mistake, then approve deleting the rest.',
              ],
            };
          },
        });
      });

      const expire = async () => {
        const gone = await players.removeSuspended(cutoff(), L.removals, L.removalsPerDay);
        if (gone) console.log(`Deleted ${gone} players suspended for ${SUSPENDED_DAYS} days`);
        heldNews();
      };
      let releasing: Promise<void> | undefined;
      app.onClose(() => releasing);
      app.every(3600_000, async () => {
        await expire();
        await sweep();
      });

      const pace = limiter(L.perMinute, 60_000);
      app.route(
        'POST /api/app/transaction',
        async ({ actor, req, body: read }): Promise<LinkedInstall> => {
          const who = actor.id ? actor : ((await guests.visitor(req)) ?? actor);
          requireCan(who, 'account.edit', { ownerId: who.id });
          const player = who.id!;
          pace(player);
          const sent = body<LinkInstall>(await read());
          // Nothing else belongs here, least of all an age.
          if (Object.keys(sent).some((k) => k !== 'jws'))
            throw new HttpError(400, 'Send only the signed transaction');
          const { id, environment } = verified(() => apple.install(sent.jws));
          if (!id) return { linked: false };
          const known = () =>
            store.get(
              'SELECT 1 FROM app_installs WHERE environment = ? AND install = ? AND player = ?',
              environment,
              id,
              player,
            );
          if (await known()) return { linked: true };
          await store.tx(async () => {
            await store.guard(`consent:${environment}:${id}`);
            await store.guard(`consent:player:${player}`);
            // The player may have gone while the signature was checked.
            if (!(await players.get(player))) throw new HttpError(401, 'Sign in first');
            await store.run(
              `INSERT INTO app_installs (environment, install, player, at) VALUES (?, ?, ?, ?)
               ON CONFLICT DO NOTHING`,
              environment,
              id,
              player,
              Date.now(),
            );
            await trim(player, environment, id);
          });
          return { linked: true };
        },
        { bodyBytes: L.linkBytes },
      );

      // Apple's signature is the only credential. One notice at a time, so that a
      // repeat arriving alongside the first finds it handled.
      const one = serializer();
      app.route(
        'POST /api/app-store/notifications',
        async ({ raw }) => {
          let sent: unknown;
          const text = (await raw()).toString();
          try {
            sent = JSON.parse(text);
          } catch {
            throw new HttpError(400, 'That is not valid JSON');
          }
          const { signedPayload } = body<{ signedPayload: unknown }>(sent);
          const n = verified(() => apple.notice(signedPayload), true);
          const install = n.rescinded;
          if (!install) return { ok: true };
          await one(n.id, async () => {
            if (await store.get('SELECT 1 FROM app_store_notices WHERE id = ?', n.id)) return;
            const linked = await store.all<{ player: string }>(
              'SELECT player FROM app_installs WHERE environment = ? AND install = ?',
              n.environment,
              install,
            );
            // Each on its own, so that one failure holds back nobody else. The
            // notice is recorded last, and Apple's retry finishes what failed.
            let failed: unknown;
            let done = 0;
            for (const { player } of linked)
              await players.setSuspended(player, true).then(
                (ok) => {
                  if (ok) done++;
                },
                (e) => {
                  failed = e;
                },
              );
            if (done) suspendedNews();
            if (failed) throw failed;
            await store.run(
              'INSERT INTO app_store_notices (id, at) VALUES (?, ?) ON CONFLICT DO NOTHING',
              n.id,
              Date.now(),
            );
            const spared = linked.length - done;
            console.log(
              `Consent withdrawn in ${n.environment}: ${done} suspended${spared ? `, ${spared} exempt` : ''}`,
            );
          });
          return { ok: true };
        },
        { bodyBytes: L.noticeBytes },
      );

      const mod = { allow: 'moderate' as const, bodyBytes: 1024 };
      app.route(
        'GET /api/suspensions',
        async (): Promise<Suspensions> => {
          const held = await players.heldSuspensions(cutoff());
          return {
            players: (await players.suspended(L.listed)).map((s) => ({
              ...s,
              until: suspendedUntil(s.at),
            })),
            held: held && { count: held.count, through: held.through },
          };
        },
        mod,
      );
      app.route(
        'POST /api/suspensions/release',
        async ({ body: read }) => {
          const { through } = body<{ through: unknown }>(await read());
          if (typeof through !== 'number' || !Number.isInteger(through) || through > cutoff())
            throw new HttpError(400, 'Name the deletions to approve');
          if (!(await players.releaseHeld(through)))
            throw new HttpError(409, 'No deletions are on hold');
          // Deleting goes on after the answer. The hourly sweep finishes what this leaves.
          releasing = expire().catch((e) => console.error(e));
          return { ok: true };
        },
        mod,
      );
      app.route(
        'POST /api/suspensions/:id/lift',
        async ({ params }) => {
          if (!(await players.setSuspended(params.id, false)))
            throw new HttpError(404, 'That player is gone');
          return { ok: true };
        },
        mod,
      );
    },
  });
}

export default consentFeature();
