import { join } from 'node:path';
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
import { HttpError, Reply, requireCan } from '../core/http';
import { gauge } from '../core/limit';
import { openBlobs } from '../core/store';
import { MATCHES } from '../matches/service';
import { body, gameFor, intParam, serializer } from '../matches/shared';
import { PUBLISHING } from '../publish/service';
import { jpegSize } from './jpeg';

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
  const bad = new HttpError(400, "That screenshot couldn't be read. Remove it and try again.");
  if (typeof v !== 'string') throw bad;
  const large = new HttpError(413, 'That screenshot is too large. Remove it and try again.');
  if (v.length > Math.ceil(FEEDBACK.shotBytes / 3) * 4) throw large;
  const data = Buffer.from(v, 'base64');
  if (data.length > FEEDBACK.shotBytes) throw large;
  const size = jpegSize(data);
  if (!size) throw bad;
  if (Math.max(size.width, size.height) > FEEDBACK.shotSide) throw large;
  return data;
}

export default defineFeature({
  name: 'feedback',
  after: ['auth'],
  migrations: [SQL, MISTAKE_SQL],
  setup(app) {
    const { store } = app;
    const people = app.services.get(PLAYERS);
    // A folder of its own, so sweeping it can't touch other features' files.
    const shots = openBlobs(join(app.config.dataDir, 'feedback'));
    const turn = serializer();
    const alone = <T>(work: () => Promise<T>) => turn('shots', work);
    // Addresses stay in memory only.
    const perClient = app.clientLimit(L.perClientHour, HOUR);
    const reading = gauge(L.inFlight);

    const count = (where: string, ...p: (string | number)[]) =>
      store.get<{ n: number }>(`SELECT count(*) AS n FROM feedback WHERE ${where}`, ...p)!.n;

    /** Drops feedback past its age or the storage limits, and screenshots nothing uses. */
    const sweep = () =>
      alone(async () => {
        store.run('DELETE FROM feedback WHERE at < ?', Date.now() - FEEDBACK.keepDays * DAY);
        store.run(
          `DELETE FROM feedback WHERE id IN (
             SELECT id FROM (
               SELECT id, row_number() OVER w AS n, sum(bytes) OVER w AS total FROM feedback
               WINDOW w AS (ORDER BY id DESC)
             ) WHERE n > ? OR total > ?
           )`,
          L.kept,
          L.keptBytes,
        );
        await shots.sweep(
          () =>
            new Set(
              store
                .all<{ shot: string }>('SELECT shot FROM feedback WHERE shot IS NOT NULL')
                .map((r) => r.shot),
            ),
        );
      }).catch((e) => console.error(e));
    app.onStart(sweep);
    app.every(HOUR, sweep);
    app.onClose(() => alone(async () => {}));

    people.onDelete((id) => {
      if (store.run('DELETE FROM feedback WHERE player = ?', id).changes) return () => void sweep();
    });
    app.services.find(GUEST_PLAYERS)?.onMerge((guest, account) => {
      store.run('UPDATE feedback SET player = ? WHERE player = ?', account, guest);
    });
    app.onStart(() => {
      app.services.find(PUBLISHING)?.onRetire((slug) => {
        if (store.run('DELETE FROM feedback WHERE game = ?', slug).changes) void sweep();
      });
    });

    const allow = (actor: Actor) => {
      const since = Date.now() - DAY;
      if (actor.id && count('player = ? AND at > ?', actor.id, since) >= L.perPlayerDay)
        throw new HttpError(429, "You've sent a lot of feedback today. Try again tomorrow.");
      if (
        count('at > ?', since) >= L.perDay ||
        (!hasAccount(actor) && count('at > ? AND anonymous = 1', since) >= L.anonymousPerDay)
      )
        throw new HttpError(429, "We've had a lot of feedback today. Try again tomorrow.");
    };

    /** A page left open across a release still names the version it shows. */
    const readVersion = (game: GameDetail, v: unknown) => {
      if (typeof v !== 'string' || !isHash(v)) throw new HttpError(400, 'Bad version');
      if (v === game.version) return v;
      const release = app.services.find(PUBLISHING)?.release(v);
      if (release ? release.slug !== game.slug : game.ownerId !== null)
        throw new HttpError(400, 'Bad version');
      return v;
    };

    app.route(
      'POST /api/games/:slug/feedback',
      async ({ req, actor, params, body: read }) => {
        const game = await gameFor(app, actor, params.slug, 'game.feedback');
        allow(actor);
        perClient(req);
        const release = reading('');
        if (!release) throw new HttpError(503, 'Zolvery is busy right now. Try again in a moment.');
        try {
          const o = body<NewFeedback>(await read());
          const text = readText(o.text);
          const version = readVersion(game, o.version);
          const view = readViewport(o.viewport);
          const shot = readShot(o.shot);
          const mistake = o.mistake === undefined ? null : body<{ match: string }>(o.mistake);
          const played =
            typeof mistake?.match === 'string' && actor.id
              ? app.services.find(MATCHES)?.get(mistake.match)
              : null;
          const day =
            played?.game === game.slug &&
            played.entry?.series === CALENDAR &&
            played.seats.some((p) => p.player === actor.id)
              ? played.entry.key
              : null;
          await alone(async () => {
            const hash = shot && (await shots.put(shot));
            try {
              // The sender may have been deleted or hidden while the body arrived.
              const now = actor.id ? people.get(actor.id) : actor;
              if (!now) throw new HttpError(401, 'Sign in first');
              requireCan(now, 'game.feedback', game);
              allow(now);
              store.run(
                `INSERT INTO feedback (game, title, version, width, height, scale, text, player, anonymous, at, shot, bytes, mistake, day)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
              );
            } catch (e) {
              if (hash && !count('shot = ?', hash)) await shots.delete(hash);
              throw e;
            }
          });
        } finally {
          release();
        }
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
        const only = url.searchParams.has('mistakes') ? 'mistake = 1' : '1';
        const rows = store.all<Row>(
          `SELECT * FROM feedback WHERE id < ? AND ${only} ORDER BY id DESC LIMIT ?`,
          before,
          L.page + 1,
        );
        const games = new Map<string, GameDetail | null>();
        const items: Feedback[] = [];
        for (const r of rows.slice(0, L.page)) {
          if (!games.has(r.game)) games.set(r.game, await app.catalog.get(r.game));
          const g = games.get(r.game);
          const p = r.player ? people.get(r.player) : null;
          items.push({
            id: r.id,
            game: g
              ? { slug: g.slug, name: g.manifest.name }
              : { slug: r.game, name: r.title, gone: true },
            version: r.version,
            current: g?.version === r.version,
            viewport: { width: r.width, height: r.height, scale: r.scale },
            text: r.text,
            by: p ? { id: r.player!, name: p.name } : null,
            at: r.at,
            shot: r.shot ? `/api/feedback/${r.id}/shot` : null,
            ...(r.mistake ? { mistake: { day: r.day } } : {}),
          });
        }
        return {
          items,
          total: count(only),
          more: rows.length > L.page ? items[items.length - 1].id : null,
        };
      },
      mod,
    );
    const idOf = (v: string) => (/^\d{1,15}$/.test(v) ? Number(v) : 0);
    app.route(
      'GET /api/feedback/:id/shot',
      async ({ params }) => {
        const r = store.get<{ shot: string | null }>(
          'SELECT shot FROM feedback WHERE id = ?',
          idOf(params.id),
        );
        const file = r?.shot && (await shots.file(r.shot));
        if (!file) throw new HttpError(404, 'Not found');
        return new Reply(file, {
          'content-type': 'image/jpeg',
          'cache-control': 'private, no-store',
          'content-security-policy': "default-src 'none'; sandbox",
          'cross-origin-resource-policy': 'same-origin',
          'x-content-type-options': 'nosniff',
        });
      },
      mod,
    );
    app.route(
      'POST /api/feedback/:id/delete',
      async ({ params }) => {
        store.run('DELETE FROM feedback WHERE id = ?', idOf(params.id));
        await sweep();
        return { ok: true };
      },
      mod,
    );
  },
});
