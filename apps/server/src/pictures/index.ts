import { randomBytes } from 'node:crypto';
import {
  type Actor,
  can,
  type NewPicture,
  type OwnPicture,
  PICTURE,
  type Pictures,
} from 'zolvery/platform';
import { blockedBy, defineFeature, PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { type Ctx, HttpError, imageReply, requireCan } from '../core/http';
import { limiter } from '../core/limit';
import { decodeSquare, encodeSquare, packPixels, resizeSquare, unpackPixels } from '../core/png';
import { body } from '../core/shared';
import { keptBlobs, readUpload, uploadGate } from '../core/uploads';
import { PICTURES, PIXELS_SIDE } from './service';

// One row per player. A row a moderator hid outlives its file, so its owner
// can't simply upload again.
// `blob` is the PNG browsers load. `pixels` is the same picture for drawing previews.
const SQL = `
CREATE TABLE pictures (
  player TEXT PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
  id TEXT NOT NULL UNIQUE,
  blob TEXT,
  pixels TEXT,
  bytes INTEGER NOT NULL,
  at INTEGER NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX pictures_blob ON pictures (blob) WHERE blob IS NOT NULL;
CREATE INDEX pictures_pixels ON pictures (pixels) WHERE pixels IS NOT NULL;`;

const HOUR = 3600_000;
const L = BUDGET.pictures;
const SAY = {
  bad: "That picture couldn't be read. Try another one.",
  large: 'That picture is too large. Try another one.',
};

interface Row {
  player: string;
  id: string;
  blob: string | null;
  pixels: string | null;
  hidden: number;
}

const hashes = (r: Row | undefined) => (r?.blob && r.pixels ? [r.blob, r.pixels] : []);

const own = (r: Row | undefined): OwnPicture =>
  r?.hidden ? { picture: null, removed: true } : { picture: r?.id ?? null };

export default defineFeature({
  name: 'pictures',
  after: ['auth'],
  migrations: [SQL],
  setup(app) {
    const { store } = app;
    const people = app.services.get(PLAYERS);
    const files = keptBlobs(
      app,
      'pictures',
      async (hashes) =>
        new Set(
          (
            await store.all<{ blob: string }>(
              `SELECT blob FROM pictures WHERE blob IN (?)
               UNION ALL SELECT pixels FROM pictures WHERE pixels IN (?)`,
              hashes,
              hashes,
            )
          ).map((r) => r.blob),
        ),
    );
    const gate = uploadGate(L.inFlight);
    const hourly = limiter(L.perHour, HOUR);
    const daily = limiter(L.perDay, 24 * HOUR);
    const perClient = app.clientLimit(L.perClientHour, HOUR);
    const everyone = limiter(L.perMinute, 60_000);
    const removals = limiter(L.removalsPerMinute, 60_000);

    const ofPlayer = async (player: string) =>
      store.get<Row>('SELECT * FROM pictures WHERE player = ?', player);
    const byId = async (id: string) => store.get<Row>('SELECT * FROM pictures WHERE id = ?', id);
    const isPublic = async (
      r: Row | undefined,
    ): Promise<(Row & { blob: string; pixels: string }) | null> =>
      r?.blob && r.pixels && !r.hidden && (await people.names([r.player])).has(r.player)
        ? { ...r, blob: r.blob, pixels: r.pixels }
        : null;

    people.onDelete(async (id) => {
      const old = hashes(await ofPlayer(id));
      await store.run('DELETE FROM pictures WHERE player = ?', id);
      if (old.length) return async () => void files.drop(...old);
    });

    app.services.provide(PICTURES, {
      async of(player) {
        return (await isPublic(await ofPlayer(player)))?.id ?? null;
      },
      async pixels(id, side = PIXELS_SIDE) {
        const r = await isPublic(await byId(id));
        if (!r) return null;
        const data = await files.get(r.pixels);
        // It may have been taken down while it was read.
        if (!data || !(await isPublic(await byId(id)))) return null;
        try {
          const px = unpackPixels(data, PIXELS_SIDE);
          const to = Math.max(1, Math.min(PIXELS_SIDE * 2, Math.round(side) || PIXELS_SIDE));
          return resizeSquare(px, PIXELS_SIDE, to);
        } catch (e) {
          console.error(e);
          return null;
        }
      },
      async find(id) {
        const r = await byId(id);
        return r ? { id, player: r.player, hidden: !!r.hidden, stored: !!r.blob } : null;
      },
      setHidden: (id, hidden) =>
        store.tx(async () => {
          const r = await byId(id);
          if (!r) return false;
          if (!hidden && !r.blob) await store.run('DELETE FROM pictures WHERE id = ?', id);
          else await store.run('UPDATE pictures SET hidden = ? WHERE id = ?', hidden ? 1 : 0, id);
          return true;
        }),
    });

    /** Refuses an upload this player can't make now. */
    const allow = async (id: string) => {
      const now = await people.get(id);
      if (!now) throw new HttpError(401, 'Sign in first');
      requireCan(now, 'account.picture', { ownerId: id });
      const r = await ofPlayer(id);
      if (r?.hidden)
        throw new HttpError(
          403,
          "A moderator removed your profile picture, so you can't add another for now.",
        );
      if (!r) {
        const { n } = (await store.get<{ n: number }>(
          'SELECT coalesce(sum(bytes), 0) AS n FROM pictures',
        ))!;
        if (n >= L.keptBytes)
          throw new HttpError(503, "We can't take new profile pictures right now. Try later.");
      }
      return r;
    };
    const self = ({ actor, require }: Ctx) => {
      require('account.edit', { ownerId: actor.id });
      return actor.id!;
    };

    app.route('GET /api/account/picture', async (ctx) => own(await ofPlayer(self(ctx))));

    app.route(
      'POST /api/account/picture',
      async (ctx): Promise<OwnPicture> => {
        const id = self(ctx);
        ctx.require('account.photo');
        await allow(id);
        try {
          hourly(id);
          daily(id);
        } catch {
          throw new HttpError(429, "You've changed your picture a lot. Try again later.");
        }
        perClient(ctx.req);
        everyone('all');
        const { row, old } = await gate(async () => {
          const { image } = body<NewPicture>(await ctx.body());
          const px = decodeSquare(readUpload(image, PICTURE.bytes, SAY), PICTURE.side);
          if (!px) throw new HttpError(400, SAY.bad);
          // Written anew from its pixels, so nothing but the picture is kept.
          const png = encodeSquare(px, PICTURE.side);
          const copy = packPixels(resizeSquare(px, PICTURE.side, PIXELS_SIDE));
          return files.keepAll([png, copy], ([blob, pixels]) =>
            store.tx(async () => {
              // The account or its picture may have changed while the body arrived.
              const old = hashes(await allow(id));
              const row = {
                player: id,
                id: randomBytes(12).toString('base64url'),
                blob,
                pixels,
                hidden: 0,
              };
              await store.run(
                `INSERT INTO pictures (player, id, blob, pixels, bytes, at)
               VALUES (?, ?, ?, ?, ?, ?)
               ON CONFLICT (player) DO UPDATE SET id = excluded.id, blob = excluded.blob,
                 pixels = excluded.pixels, bytes = excluded.bytes, at = excluded.at, hidden = 0`,
                id,
                row.id,
                blob,
                pixels,
                png.length + copy.length,
                Date.now(),
              );
              return { row, old };
            }),
          );
        });
        if (old.length) await files.drop(...old);
        return own(row);
      },
      { bodyBytes: L.bodyBytes },
    );

    app.route(
      'POST /api/account/picture/remove',
      async (ctx): Promise<OwnPicture> => {
        const id = self(ctx);
        removals(id);
        const r = await store.tx(async () => {
          const r = await ofPlayer(id);
          if (r?.hidden)
            await store.run(
              'UPDATE pictures SET blob = NULL, pixels = NULL, bytes = 0 WHERE player = ?',
              id,
            );
          else await store.run('DELETE FROM pictures WHERE player = ?', id);
          return r;
        });
        if (r?.blob) await files.drop(...hashes(r));
        return own(r?.hidden ? r : undefined);
      },
      { bodyBytes: 1024 },
    );

    /** Whether `viewer` sees this picture beside its owner's name. */
    const shown = (viewer: Actor, r: Row, visible: Map<string, string>) =>
      !!r.blob &&
      !r.hidden &&
      (visible.has(r.player) || can(viewer, 'player.view', { ownerId: r.player, hidden: true }));

    app.route('GET /api/pictures', async ({ actor, url }): Promise<Pictures> => {
      const ids = (url.searchParams.get('players') ?? '').split(',').filter(Boolean);
      if (ids.length > PICTURE.batch) throw new HttpError(400, 'Ask about fewer players');
      if (!ids.length) return {};
      const rows = await store.all<Row>('SELECT * FROM pictures WHERE player IN (?)', ids);
      const visible = await people.names(rows.map((r) => r.player));
      const blocked = await blockedBy(app, actor.id);
      const out: Pictures = {};
      for (const r of rows)
        if (!blocked.has(r.player) && shown(actor, r, visible)) out[r.player] = r.id;
      return out;
    });

    app.route('GET /api/pictures/:file', async ({ actor, params }) => {
      const r = params.file.endsWith('.png') ? await byId(params.file.slice(0, -4)) : undefined;
      // Moderators also see what they removed.
      const seen =
        r?.blob &&
        (can(actor, 'moderate') ||
          (!(await blockedBy(app, actor.id)).has(r.player) &&
            shown(actor, r, await people.names([r.player]))));
      return imageReply(
        seen ? await files.file(r.blob!) : null,
        'image/png',
        'private, max-age=600',
        true,
      );
    });
  },
});
