import {
  type Actor,
  CALENDAR,
  FEEDBACK,
  type Feedback,
  type FeedbackList,
  type GameDetail,
  hasAccount,
  type NewFeedback,
  type Viewport,
} from 'zolvery/platform';
import { defineFeature, GUEST_PLAYERS, PLAYERS } from '../core/app';
import { isHash } from '../core/catalog';
import { BUDGET } from '../core/config';
import { HttpError, imageReply, requireCan } from '../core/http';
import { body, gameFor, intParam } from '../core/shared';
import { inBatches } from '../core/store';
import { keptBlobs, readUpload, uploadGate } from '../core/uploads';
import { caller } from '../matches/caller';
import { MATCHES } from '../matches/service';
import { PUBLISHING } from '../publish/service';
import { jpegSize } from './jpeg';
import { metaOf, storedMeta } from './meta';
import { FEEDBACK_WEBHOOK, feedbackWebhook, shotLinks, webhookConfig } from './webhook';

const SQL = `
CREATE TABLE feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game TEXT NOT NULL,
  title TEXT NOT NULL,
  version TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  scale REAL NOT NULL,
  text TEXT NOT NULL,
  player TEXT,
  anonymous INTEGER NOT NULL,
  at INTEGER NOT NULL,
  shot TEXT,
  bytes INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX feedback_at ON feedback (at);
CREATE INDEX feedback_player ON feedback (player, at) WHERE player IS NOT NULL;
CREATE INDEX feedback_shot ON feedback (shot) WHERE shot IS NOT NULL;`;

const MISTAKE_SQL = `
ALTER TABLE feedback ADD COLUMN mistake INTEGER NOT NULL DEFAULT 0;
ALTER TABLE feedback ADD COLUMN day TEXT;`;

const META_SQL = 'ALTER TABLE feedback ADD COLUMN meta TEXT;';

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const L = BUDGET.feedback;

interface Row {
  id: number;
  game: string;
  title: string;
  version: string;
  width: number;
  height: number;
  scale: number;
  text: string;
  player: string | null;
  at: number;
  shot: string | null;
  mistake: number;
  day: string | null;
  meta: string | null;
}

const side = (v: unknown): v is number =>
  Number.isInteger(v) && (v as number) > 0 && (v as number) <= 20_000;

function readViewport(v: unknown): Viewport {
  const { width, height, scale } = body<Viewport>(v);
  if (!side(width) || !side(height) || typeof scale !== 'number' || !(scale > 0 && scale <= 10))
    throw new HttpError(400, 'Bad window size');
  return { width, height, scale: Math.round(scale * 100) / 100 };
}

function readText(v: unknown): string {
  if (typeof v !== 'string') throw new HttpError(400, 'Write a few words first');
  const text = v
    .replace(/\r\n?/g, '\n')
    // biome-ignore lint/suspicious/noControlCharactersInRegex: keeps tabs and line breaks only.
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
    .trim();
  if (!text) throw new HttpError(400, 'Write a few words first');
  if (text.length > FEEDBACK.textMax)
    throw new HttpError(400, `Keep feedback under ${FEEDBACK.textMax} characters`);
  return text;
}

function readShot(v: unknown): Buffer | null {
  if (v === undefined || v === null) return null;
  const say = {
    bad: "That screenshot couldn't be read. Remove it and try again.",
    large: 'That screenshot is too large. Remove it and try again.',
  };
  const data = readUpload(v, FEEDBACK.shotBytes, say);
  const size = jpegSize(data);
  if (!size) throw new HttpError(400, say.bad);
  if (Math.max(size.width, size.height) > FEEDBACK.shotSide) throw new HttpError(413, say.large);
  return data;
}

export default defineFeature({
  name: 'feedback',
  after: ['auth'],
  migrations: [SQL, MISTAKE_SQL, META_SQL],
  setup(app) {
    const { store } = app;
    const people = app.services.get(PLAYERS);
    // Addresses stay in memory only.
    const perClient = app.clientLimit(L.perClientHour, HOUR);
    const gate = uploadGate(L.inFlight);

    const count = async (where: string, ...p: (string | number)[]) =>
      (await store.get<{ n: number }>(`SELECT count(*) AS n FROM feedback WHERE ${where}`, ...p))!
        .n;

    // Feedback past its age or the storage limits goes, with screenshots nothing uses.
    const shots = keptBlobs(
      app,
      'feedback',
      async (hashes) =>
        new Set(
          (
            await store.all<{ shot: string }>('SELECT shot FROM feedback WHERE shot IN (?)', hashes)
          ).map((r) => r.shot),
        ),
      async () => {
        const clear = (where: string, ...p: number[]) =>
          inBatches(
            store,
            async (limit) =>
              (
                await store.run(
                  `DELETE FROM feedback WHERE id IN (SELECT id FROM (${where}) AS old LIMIT ?)`,
                  ...p,
                  limit,
                )
              ).changes,
          );
        await clear('SELECT id FROM feedback WHERE at < ?', Date.now() - FEEDBACK.keepDays * DAY);
        await clear(
          `SELECT id FROM (
             SELECT id, row_number() OVER w AS n, sum(bytes) OVER w AS total FROM feedback
             WINDOW w AS (ORDER BY id DESC)
           ) AS ranked WHERE n > ? OR total > ?`,
          L.kept,
          L.keptBytes,
        );
      },
    );
    const { sweep } = shots;

    const to = webhookConfig(app.config);
    const links = to && shotLinks(to.secret, app.config.origin);
    const hook =
      to &&
      feedbackWebhook(to, async (id) => {
        const r = await store.get<Omit<Row, 'player'>>(
          'SELECT id, game, version, width, height, scale, text, at, shot, meta FROM feedback WHERE id = ?',
          id,
        );
        if (!r) return null;
        return {
          id: r.id,
          game: r.game,
          version: r.version,
          text: r.text,
          viewport: { width: r.width, height: r.height, scale: r.scale },
          meta: storedMeta(r),
          createdAt: new Date(r.at).toISOString(),
          screenshotUrl: r.shot ? links!.sign(r.id) : null,
        };
      });
    if (hook) {
      app.services.provide(FEEDBACK_WEBHOOK, { on: true });
      app.onClose(hook.close);
    }

    people.onDelete(async (id) => {
      if ((await store.run('DELETE FROM feedback WHERE player = ?', id)).changes)
        return async () => void sweep();
    });
    app.services.find(GUEST_PLAYERS)?.onMerge(async (guest, account) => {
      await store.run('UPDATE feedback SET player = ? WHERE player = ?', account, guest);
    });
    app.onStart(() => {
      app.services.find(PUBLISHING)?.onRetire(async (slug) => {
        if ((await store.run('DELETE FROM feedback WHERE game = ?', slug)).changes)
          store.afterCommit(() => void sweep());
      });
    });

    const allow = async (actor: Actor) => {
      const since = Date.now() - DAY;
      if (actor.id && (await count('player = ? AND at > ?', actor.id, since)) >= L.perPlayerDay)
        throw new HttpError(429, "You've sent a lot of feedback today. Try again tomorrow.");
      if (
        (await count('at > ?', since)) >= L.perDay ||
        (!hasAccount(actor) &&
          (await count('at > ? AND anonymous = 1', since)) >= L.anonymousPerDay)
      )
        throw new HttpError(429, "We've had a lot of feedback today. Try again tomorrow.");
    };

    /** A page left open across a release still names the version it shows. */
    const readVersion = async (game: GameDetail, v: unknown) => {
      if (typeof v !== 'string' || !isHash(v)) throw new HttpError(400, 'Bad version');
      if (v === game.version) return v;
      const release = await app.services.find(PUBLISHING)?.release(v);
      if (release ? release.slug !== game.slug : game.ownerId !== null)
        throw new HttpError(400, 'Bad version');
      return v;
    };

    app.route(
      'POST /api/games/:slug/feedback',
      async ({ req, actor, params, body: read }) => {
        const game = await gameFor(app, actor, params.slug, 'game.feedback');
        await allow(actor);
        perClient(req);
        await gate(async () => {
          const o = body<NewFeedback>(await read());
          const text = readText(o.text);
          const version = await readVersion(game, o.version);
          const view = readViewport(o.viewport);
          const meta = metaOf(req, o.commit);
          const shot = readShot(o.shot);
          const mistake = o.mistake === undefined ? null : body<{ match: string }>(o.mistake);
          const who =
            typeof mistake?.match === 'string' ? (await caller(app, { actor, req })).id : null;
          const played = who ? await app.services.find(MATCHES)?.get(mistake!.match!) : null;
          const day =
            played?.game === game.slug &&
            played.entry?.series === CALENDAR &&
            played.seats.some((p) => p.player === who)
              ? played.entry.key
              : null;
          const record = (hash: string | null) =>
            store.tx(async () => {
              await store.guard('feedback');
              // The sender may have been deleted or hidden while the body arrived.
              const now = actor.id ? await people.get(actor.id) : actor;
              if (!now) throw new HttpError(401, 'Sign in first');
              requireCan(now, 'game.feedback', game);
              await allow(now);
              const { id } = (await store.get<{ id: number }>(
                `INSERT INTO feedback (game, title, version, width, height, scale, text, player, anonymous, at, shot, bytes, mistake, day, meta)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
                game.slug,
                game.manifest.name,
                version,
                view.width,
                view.height,
                view.scale,
                text,
                now.id,
                hasAccount(now) ? 0 : 1,
                Date.now(),
                hash,
                shot?.length ?? 0,
                mistake ? 1 : 0,
                day,
                meta,
              ))!;
              if (hook) store.afterCommit(() => hook.send(id));
            });
          if (shot) await shots.keep(shot, record);
          else await record(null);
        });
        await sweep();
        return { ok: true };
      },
      { bodyBytes: L.bodyBytes },
    );

    const mod = { allow: 'moderate' as const };
    app.route(
      'GET /api/feedback',
      async ({ url }): Promise<FeedbackList> => {
        const before = intParam(
          url.searchParams.get('before'),
          Number.MAX_SAFE_INTEGER,
          Number.MAX_SAFE_INTEGER,
        );
        const only = url.searchParams.has('mistakes') ? 'mistake = 1' : '1 = 1';
        const rows = await store.all<Row>(
          `SELECT * FROM feedback WHERE id < ? AND ${only} ORDER BY id DESC LIMIT ?`,
          before,
          L.page + 1,
        );
        const games = new Map<string, GameDetail | null>();
        const items: Feedback[] = [];
        for (const r of rows.slice(0, L.page)) {
          if (!games.has(r.game)) games.set(r.game, await app.catalog.get(r.game));
          const g = games.get(r.game);
          const p = r.player ? await people.get(r.player) : null;
          items.push({
            id: r.id,
            game: g
              ? { slug: g.slug, name: g.manifest.name }
              : { slug: r.game, name: r.title, gone: true },
            version: r.version,
            current: g?.version === r.version,
            viewport: { width: r.width, height: r.height, scale: r.scale },
            meta: storedMeta(r),
            text: r.text,
            by: p ? { id: r.player!, name: p.name } : null,
            at: r.at,
            shot: r.shot ? `/api/feedback/${r.id}/shot` : null,
            ...(r.mistake ? { mistake: { day: r.day } } : {}),
          });
        }
        return {
          items,
          total: await count(only),
          more: rows.length > L.page ? items[items.length - 1].id : null,
        };
      },
      mod,
    );
    const idOf = (v: string) => (/^\d{1,15}$/.test(v) ? Number(v) : 0);
    app.route(
      'GET /api/feedback/:id/shot',
      async ({ params }) => {
        const r = await store.get<{ shot: string | null }>(
          'SELECT shot FROM feedback WHERE id = ?',
          idOf(params.id),
        );
        return imageReply(
          r?.shot ? await shots.file(r.shot) : null,
          'image/jpeg',
          'private, no-store',
          true,
        );
      },
      mod,
    );
    // The signature is the permission here, so the receiver needs no session.
    if (links)
      app.route('GET /api/feedback/:id/shot/signed', async ({ params, url }) => {
        const id = links.open(params.id, url.searchParams);
        if (id === null) throw new HttpError(403, 'This link is invalid or has expired');
        const r = await store.get<{ shot: string | null }>(
          'SELECT shot FROM feedback WHERE id = ?',
          id,
        );
        return imageReply(
          r?.shot ? await shots.file(r.shot) : null,
          'image/jpeg',
          'private, no-store',
        );
      });
    app.route(
      'POST /api/feedback/:id/delete',
      async ({ params }) => {
        await store.run('DELETE FROM feedback WHERE id = ?', idOf(params.id));
        await sweep();
        return { ok: true };
      },
      mod,
    );
  },
});
