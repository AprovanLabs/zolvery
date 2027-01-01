// Private games, invitations to them, and review before they are listed.
import { createHash, randomBytes } from 'node:crypto';
import { readPlaythrough } from 'zolvery/maker';
import {
  type Action,
  CHECKLIST,
  type CheckResult,
  can,
  type DailyContent,
  type Decision,
  type Delist,
  type EntryInfo,
  LAYOUT_CHECKS,
  type MakerGame,
  type Playthrough,
  REVIEW_LIMITS,
  type ReviewDecision,
  type ReviewDetail,
  type ReviewQueue,
  type ReviewState,
  type ReviewStatus,
  type ScanBuild,
  type SetUnlisted,
  type Submission,
  type SubmitRequest,
  type SubmitResult,
} from 'zolvery/platform';
import { type Json, takesContent } from 'zolvery/runtime';
import { defineFeature, PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { type Ctx, HttpError } from '../core/http';
import { limiter } from '../core/limit';
import * as sequential from '../core/seq';
import { body, namer, serializer } from '../core/shared';
import { DISCOVERY } from '../discovery/service';
import { dailyOf, fillingOf } from '../matches/content';
import { entryTableSql } from '../matches/schema';
import { INFO, type InfoRow } from '../matches/series';
import { MATCHES } from '../matches/service';
import { LISTINGS, PUBLISHING, type StoredVersion } from '../publish/service';
import { createInvites, INVITES_SQL } from './invites';

const SQL = `
CREATE TABLE review_submissions (
  id TEXT PRIMARY KEY,
  game TEXT NOT NULL,
  slug TEXT NOT NULL,
  owner TEXT NOT NULL,
  number INTEGER NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  is_update INTEGER NOT NULL,
  status TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  reply TEXT NOT NULL DEFAULT '',
  reset INTEGER NOT NULL DEFAULT 0,
  checks TEXT NOT NULL DEFAULT '[]',
  layout TEXT,
  content TEXT NOT NULL DEFAULT '[]',
  playthrough TEXT,
  submitted INTEGER NOT NULL,
  decided INTEGER
);
CREATE INDEX review_submissions_game ON review_submissions (game, submitted);
CREATE INDEX review_submissions_slug ON review_submissions (slug);
CREATE INDEX review_submissions_owner ON review_submissions (owner, status);
CREATE INDEX review_submissions_status ON review_submissions (status, submitted);
CREATE TABLE review_held (
  game TEXT NOT NULL, day TEXT NOT NULL, content TEXT NOT NULL,
  PRIMARY KEY (game, day)
);`;

/** Keys held content by series entry. */
const SERIES_SQL = entryTableSql('review_held', 'content TEXT NOT NULL', 'content');
// Orders a game's submissions made within the same millisecond.
const SEQ_SQL = 'ALTER TABLE review_submissions ADD COLUMN seq INTEGER NOT NULL DEFAULT 0;';
const NEWEST = 'submitted DESC, seq DESC, id DESC';
const LATEST = `CASE WHEN status = 'open' THEN 1 ELSE 0 END DESC, COALESCE(decided, submitted) DESC,
  seq DESC, id DESC`;
const HELD = "game = ? AND series = 'daily'";

interface Row {
  id: string;
  game: string;
  slug: string;
  owner: string;
  number: number;
  name: string;
  kind: Submission['kind'];
  is_update: number;
  status: ReviewStatus;
  note: string;
  reply: string;
  reset: number;
  submitted: number;
  decided: number | null;
}
interface Full extends Row {
  checks: string;
  layout: string | null;
  content: string;
  playthrough: string | null;
}

// Lists leave out the large columns.
const COLS =
  'id, game, slug, owner, number, name, kind, is_update, status, note, reply, reset, submitted, decided';
const FOREVER = '9999-12-31';
const DECISIONS: readonly Decision[] = ['approved', 'changes', 'declined'];

const newId = () => randomBytes(9).toString('base64url');
const stampOf = (days: DailyContent[]) =>
  createHash('sha256').update(JSON.stringify(days)).digest('hex').slice(0, 16);

function text(v: unknown, what: string) {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string' || v.length > REVIEW_LIMITS.note)
    throw new HttpError(400, `${what} can be at most ${REVIEW_LIMITS.note} characters`);
  return v.trim();
}

function versionNumber(v: unknown): number | undefined {
  if (v === undefined || v === null) return undefined;
  const n = typeof v === 'string' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1)
    throw new HttpError(400, 'Choose a version');
  return n;
}

/** Keeps only known layout checks, under their own titles. */
function readLayout(v: unknown): CheckResult[] | null {
  if (!Array.isArray(v)) return null;
  const out = new Map<string, CheckResult>();
  for (const c of v.slice(0, 20)) {
    if (typeof c?.id !== 'string' || !Object.hasOwn(LAYOUT_CHECKS, c.id)) continue;
    if (!['pass', 'warn', 'skip'].includes(c.status)) continue;
    out.set(c.id, {
      id: c.id,
      title: LAYOUT_CHECKS[c.id as keyof typeof LAYOUT_CHECKS],
      status: c.status,
      ...(typeof c.detail === 'string' && c.detail ? { detail: c.detail.slice(0, 300) } : {}),
    });
  }
  return out.size ? [...out.values()] : null;
}

const oversize = (days: DailyContent[]) =>
  days.reduce((n, d) => n + JSON.stringify(d.content).length, 0) > REVIEW_LIMITS.contentChars ||
  Buffer.byteLength(JSON.stringify(days)) > BUDGET.review.contentBytes;
const tooMuch = () =>
  new HttpError(413, 'That is too much daily content for one review. Upload fewer days at a time.');

export default defineFeature({
  name: 'review',
  after: ['auth', 'matches', 'publish'],
  migrations: [INVITES_SQL, SQL, SERIES_SQL, SEQ_SQL],
  setup(app) {
    const { store } = app;
    const people = app.services.get(PLAYERS);
    const publishing = app.services.get(PUBLISHING);
    const listings = app.services.get(LISTINGS);
    const { content, fill } = app.services.get(MATCHES);
    listings.gate();
    const invites = createInvites(app);
    const scans = limiter(BUDGET.review.perHour, 3600_000);
    const serial = serializer();

    /** Keeps changes to one game's submissions and held content from overlapping. */
    const guard = (game: string) => store.guard(`review:${game}`);
    const get = async (id: string) =>
      store.get<Full>('SELECT * FROM review_submissions WHERE id = ?', id);
    const openOf = async (game: string) =>
      store.get<Row>(
        `SELECT ${COLS} FROM review_submissions WHERE game = ? AND status = 'open'`,
        game,
      );
    const latestOf = async (game: string) =>
      store.get<Row>(
        `SELECT ${COLS} FROM review_submissions WHERE game = ? AND status != 'withdrawn'
         ORDER BY ${LATEST} LIMIT 1`,
        game,
      );
    const lastPlay = async (game: string): Promise<Playthrough | null> => {
      const r = await store.get<{ playthrough: string }>(
        `SELECT playthrough FROM review_submissions WHERE game = ? AND playthrough IS NOT NULL
         ORDER BY ${NEWEST} LIMIT 1`,
        game,
      );
      return r ? JSON.parse(r.playthrough) : null;
    };

    async function show(rows: Row[]): Promise<Submission[]> {
      const name = await namer(
        app,
        rows.map((r) => r.owner),
      );
      return await sequential.map(rows, async (r) => ({
        id: r.id,
        game: r.game,
        slug: r.slug,
        name: r.name,
        icon: (await listings.version(r.game, r.number))?.detail.icon ?? null,
        author: { id: r.owner, name: name(r.owner) },
        number: r.number,
        kind: r.kind,
        update: !!r.is_update,
        status: r.status,
        note: r.note,
        reply: r.reply,
        submittedAt: r.submitted,
        decidedAt: r.decided,
      }));
    }
    const one = async (id: string) => (await show([(await get(id))!]))[0];

    async function prune(game: string) {
      await store.run(
        `DELETE FROM review_submissions WHERE game = ? AND status != 'open' AND id NOT IN
         (SELECT id FROM review_submissions WHERE game = ? AND status != 'open'
          ORDER BY ${NEWEST} LIMIT ?)`,
        game,
        game,
        BUDGET.review.kept,
      );
      // Only the latest playthrough is ever used again.
      await store.run(
        `UPDATE review_submissions SET playthrough = NULL WHERE game = ? AND status != 'open'
         AND playthrough IS NOT NULL AND id != (SELECT id FROM review_submissions
         WHERE game = ? AND playthrough IS NOT NULL ORDER BY ${NEWEST} LIMIT 1)`,
        game,
        game,
      );
    }

    async function insert(
      v: StoredVersion,
      o: {
        kind: Row['kind'];
        update: boolean;
        status?: ReviewStatus;
        note?: string;
        reply?: string;
        reset?: boolean;
        checks?: CheckResult[];
        layout?: CheckResult[] | null;
        content?: DailyContent[];
        playthrough?: Playthrough | null;
      },
    ) {
      const id = newId();
      const now = Date.now();
      const status = o.status ?? 'open';
      await store.run(
        `INSERT INTO review_submissions (id, game, slug, owner, number, name, kind, is_update, status,
         note, reply, reset, checks, layout, content, playthrough, submitted, decided, seq)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
         (SELECT COALESCE(MAX(seq), 0) + 1 FROM review_submissions WHERE game = ?))`,
        id,
        v.game,
        v.detail.slug,
        v.detail.ownerId!,
        v.number,
        v.detail.manifest.name,
        o.kind,
        o.update ? 1 : 0,
        status,
        o.note ?? '',
        o.reply ?? '',
        o.reset ? 1 : 0,
        JSON.stringify(o.checks ?? []),
        o.layout ? JSON.stringify(o.layout) : null,
        JSON.stringify(o.content ?? []),
        o.playthrough ? JSON.stringify(o.playthrough) : null,
        now,
        status === 'open' ? null : now,
        v.game,
      );
      await prune(v.game);
      return id;
    }

    const close = async (id: string, status: ReviewStatus, reply = '') => {
      await store.run(
        `UPDATE review_submissions SET status = ?, reply = ?, decided = ?, content = '[]' WHERE id = ?`,
        status,
        reply,
        Date.now(),
        id,
      );
    };

    // Daily content

    const waits = async (slug: string, d: DailyContent) =>
      fill.fillable(slug, d.day, fillingOf(d, { any: true, held: true }));
    const held = async (slug: string, from = '', to = FOREVER): Promise<DailyContent[]> =>
      await sequential.filter(
        (
          await store.all<InfoRow & { content: string }>(
            `SELECT ${INFO}, content FROM review_held WHERE ${HELD} AND key BETWEEN ? AND ? ORDER BY key`,
            slug,
            from,
            to,
          )
        ).map(dailyOf),
        async (d) => waits(slug, d),
      );
    const hold = async (slug: string, day: string, value: Json, info: EntryInfo = {}) =>
      store.run(
        `INSERT INTO review_held (game, key, content, added, title, backfill)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (game, series, key) DO UPDATE SET content = excluded.content,
         added = excluded.added, title = excluded.title, backfill = excluded.backfill`,
        slug,
        day,
        JSON.stringify(value),
        Date.now(),
        info.title ?? null,
        info.backfill ? 1 : 0,
      );
    // Newest first, so each backfilled day joins the one after it.
    const putAll = async (slug: string, days: DailyContent[]) => {
      for (const d of [...days].reverse()) await content.put(slug, d.day, d.content, d);
      await release(slug);
    };
    const release = async (slug: string) =>
      store.run('DELETE FROM review_held WHERE game = ?', slug);

    /** Keeps one review open exactly while content waits. */
    async function tend(slug: string) {
      const g = await publishing.game(slug);
      if (!g) return;
      await guard(g.id);
      const open = await openOf(g.id);
      const waiting = (await held(slug)).length > 0;
      if (waiting && !open) {
        const v = await listings.version(g.id);
        if (v) await insert(v, { kind: 'content', update: true });
      } else if (!waiting && open?.kind === 'content') await close(open.id, 'withdrawn');
    }

    fill.claim({
      waiting: true,
      has: async (slug, day) =>
        !!(await store.get(`SELECT 1 FROM review_held WHERE ${HELD} AND key = ?`, slug, day)),
    });
    content.hold({
      async keep(actor, game, day, value, info) {
        if (game.ownerId === null || (await listings.listedAt(game.slug)) === null) return false;
        const moderator = can(actor, 'moderate');
        return store.tx(async () => {
          const g = await publishing.game(game.slug);
          if (g) await guard(g.id);
          // The game may have left the catalog meanwhile.
          if ((await listings.listedAt(game.slug)) === null) return false;
          if (moderator) {
            await store.run(`DELETE FROM review_held WHERE ${HELD} AND key = ?`, game.slug, day);
            await tend(game.slug);
            return false;
          }
          await hold(game.slug, day, value, info);
          const all = await held(game.slug);
          if (all.length > REVIEW_LIMITS.days || oversize(all)) throw tooMuch();
          await tend(game.slug);
          return true;
        });
      },
      list: held,
      drop: async (slug, day) =>
        store.tx(async () => {
          const { changes } = await store.run(
            `DELETE FROM review_held WHERE ${HELD} AND key = ?`,
            slug,
            day,
          );
          if (changes) await tend(slug);
          return changes > 0;
        }),
    });

    /** The content a decision on `r` would put in front of players. */
    async function covered(r: Full): Promise<DailyContent[]> {
      if (r.status !== 'open') return [];
      if (r.is_update) return held(r.slug);
      // Days the maker removed since stay removed.
      return await sequential.filter(
        JSON.parse(r.content) as DailyContent[],
        async (d) =>
          (await fill.fillable(r.slug, d.day, fillingOf(d, { any: true, fresh: true }))) &&
          (await content.get(r.slug, d.day)) !== null,
      );
    }

    /** Lists a private game with only the content that was reviewed. */
    async function approve(v: StoredVersion, days: DailyContent[], reset: boolean) {
      const slug = v.detail.slug;
      const first = (await listings.listedAt(slug)) === null;
      await listings.approve(v.game, v.number, reset);
      if (first) {
        for (const d of await content.replace(slug, days)) await hold(slug, d.day, d.content, d);
      } else await putAll(slug, days);
    }

    listings.onChange(async (slug, listed) => {
      if (listed) return;
      const g = await publishing.game(slug);
      if (g) await guard(g.id);
      await putAll(slug, await held(slug));
      await store.run(
        `UPDATE review_submissions SET status = 'withdrawn', decided = ?, content = '[]'
         WHERE slug = ? AND status = 'open'`,
        Date.now(),
        slug,
      );
    });
    publishing.onRetire(async (slug) => {
      await store.run('DELETE FROM review_submissions WHERE slug = ?', slug);
      await release(slug);
    });
    people.onDelete(async (id) => {
      await store.run('DELETE FROM review_submissions WHERE owner = ?', id);
    });
    /** Drops held days that can no longer be filled. */
    const expire = async (game: string, apply: boolean) => {
      let stale = false;
      for (const r of await store.all<{ key: string; backfill: number }>(
        `SELECT key, backfill FROM review_held WHERE ${HELD}`,
        game,
      )) {
        const how = fillingOf(r.backfill ? { backfill: true } : {}, { any: true, held: true });
        if (await fill.fillable(game, r.key, how)) continue;
        if (!apply) return true;
        await store.run(`DELETE FROM review_held WHERE ${HELD} AND key = ?`, game, r.key);
        stale = true;
      }
      return stale;
    };
    // One game to a transaction.
    app.every(3600_000, async () => {
      for (const { game } of await store.all<{ game: string }>(
        "SELECT DISTINCT game FROM review_held WHERE series = 'daily'",
      )) {
        if (!(await expire(game, false))) continue;
        await store.tx(async () => {
          if (await expire(game, true)) await tend(game);
        });
      }
    });

    // Makers

    const maker = { allow: 'game.create' as const, token: true };
    const owned = async (ctx: Ctx, action: Action = 'game.edit'): Promise<MakerGame> => {
      const g = await publishing.game(ctx.params.id);
      if (!g || g.id !== ctx.params.id || !can(ctx.actor, 'game.edit', g))
        throw new HttpError(404, 'That game was not found');
      ctx.require(action, g);
      return g;
    };
    const upcoming = async (slug: string | null) => (slug ? await content.pending(slug) : []);
    // The scan asks for content that will be live.
    const sampleOf = (days: DailyContent[]) => days.filter((d) => !d.backfill);

    async function scanBuild(game: string, n?: number): Promise<ScanBuild> {
      const built = await listings.scanFrame(game, n);
      const slug = (await publishing.game(game))?.slug ?? null;
      const next = takesContent(built.manifest)
        ? (slug && (await held(slug))[0]) || (await upcoming(slug))[0] || null
        : null;
      return { ...built, playthrough: await lastPlay(game), content: next };
    }

    const at = '/api/maker/games/:id';

    app.route(
      'GET /api/maker/reviews',
      async ({ actor }): Promise<Record<string, Submission>> => {
        const games = await publishing.games(actor.id!);
        const latest = new Map(
          (
            await store.all<Row>(
              `SELECT ${COLS} FROM (
                 SELECT ${COLS}, row_number() OVER (PARTITION BY game ORDER BY ${LATEST}) AS place
                 FROM review_submissions WHERE game IN (?) AND status != 'withdrawn') ranked
               WHERE place = 1`,
              games.map((g) => g.id),
            )
          ).map((r) => [r.game, r]),
        );
        const rows = games.flatMap((g) => latest.get(g.id) ?? []);
        return Object.fromEntries((await show(rows)).map((s) => [s.game, s]));
      },
      maker,
    );

    app.route(
      `GET ${at}/review`,
      async (ctx): Promise<ReviewState> => {
        const g = await owned(ctx);
        const asked = versionNumber(ctx.url.searchParams.get('version'));
        if (asked !== undefined && !(await listings.version(g.id, asked)))
          throw new HttpError(404, 'That version was not found');
        const number = asked ?? (await listings.matching(g.id));
        const latest = await latestOf(g.id);
        return {
          listed: !!g.listed,
          ...(g.unlisted ? { unlisted: true as const } : {}),
          latest: latest ? (await show([latest]))[0] : null,
          players: g.slug ? await invites.count(g.slug) : 0,
          number,
          current: !!g.listed && number !== null && number === g.live,
          held: g.slug ? (await held(g.slug)).length : 0,
        };
      },
      maker,
    );

    app.route(`POST ${at}/scan`, async (ctx) => {
      await owned(ctx);
      const { number } = body<{ number: number }>(await ctx.body());
      const g = await owned(ctx);
      scans(g.ownerId);
      return scanBuild(g.id, versionNumber(number) ?? (await listings.matching(g.id)) ?? undefined);
    });

    const room = async (g: MakerGame) => {
      if ((await openOf(g.id))?.kind === 'game')
        throw new HttpError(409, 'This game is already waiting for review');
      const { n } = (await store.get<{ n: number }>(
        `SELECT COUNT(*) AS n FROM review_submissions WHERE owner = ? AND status = 'open' AND kind = 'game'`,
        g.ownerId,
      ))!;
      if (n >= REVIEW_LIMITS.open)
        throw new HttpError(
          409,
          `You can have ${REVIEW_LIMITS.open} games waiting for review at a time`,
        );
    };

    app.route(
      `POST ${at}/submit`,
      async (ctx): Promise<SubmitResult> => {
        await owned(ctx, 'game.submit');
        const o = body<SubmitRequest>(await ctx.body());
        const note = text(o.note, 'The note');
        const asked = versionNumber(o.number);
        const layout = readLayout(o.layout);
        const given = (o.playthrough ?? null) as Playthrough | null;
        if (given && (typeof given !== 'object' || !Array.isArray(given.moves)))
          throw new HttpError(400, 'Invalid playthrough');
        return serial(ctx.actor.id!, async () => {
          const g = await owned(ctx, 'game.submit');
          await room(g);
          if (asked === undefined && (await publishing.draft(g.id))?.seq !== o.seq)
            throw new HttpError(409, 'This draft changed somewhere else. Reload to see it.');
          const number = asked ?? (await listings.matching(g.id)) ?? undefined;
          if (g.listed && number !== undefined) {
            if (number === g.live) throw new HttpError(409, 'That version is already listed');
            if ((await listings.version(g.id, number))?.approved)
              throw new HttpError(409, 'That version is approved. Make it live from Versions.');
          }
          scans(g.ownerId);

          const days = g.listed ? await held(g.slug!) : await upcoming(g.slug);
          if (oversize(days)) throw tooMuch();
          // An update may be checked against content already approved.
          const sample = sampleOf(days).length ? sampleOf(days) : sampleOf(await upcoming(g.slug));
          const play = given ?? (await lastPlay(g.id));
          const reset = o.reset === true && !!g.listed;
          const { report, version } = await listings.prepare(g.id, {
            seq: o.seq,
            number,
            note,
            reset,
            scan: { content: sample, playthrough: play },
          });
          const played = report.checks.find((c) => c.id === 'playthrough');
          if (!version)
            return { ok: false, report, ...(played?.status === 'fail' && { playthrough: true }) };

          const kept =
            played?.status === 'pass' ? readPlaythrough(play, version.detail.manifest) : null;
          if (kept && Buffer.byteLength(JSON.stringify(kept)) > BUDGET.review.playthroughBytes)
            throw new HttpError(413, 'That playthrough is too large. Record a shorter one.');
          const id = await store.tx(async () => {
            await store.guard(`review_open:${ctx.actor.id}`);
            await guard(g.id);
            const now = await owned(ctx, 'game.submit');
            await room(now);
            if (!!now.listed !== !!g.listed)
              throw new HttpError(409, 'This game changed meanwhile. Try again.');
            const waiting = await openOf(g.id);
            // Content waiting for review joins this one.
            if (waiting) await store.run('DELETE FROM review_submissions WHERE id = ?', waiting.id);
            return insert(version, {
              kind: 'game',
              update: !!g.listed,
              note,
              reset,
              checks: report.checks,
              layout,
              content: g.listed || !takesContent(version.detail.manifest) ? [] : days,
              playthrough: kept,
            });
          });
          return { ok: true, submission: await one(id), report };
        });
      },
      maker,
    );

    app.route(
      `POST ${at}/withdraw`,
      async (ctx) =>
        store.tx(async () => {
          await guard(ctx.params.id);
          const g = await owned(ctx);
          const open = await openOf(g.id);
          if (!open) throw new HttpError(409, 'Nothing is waiting for review');
          await close(open.id, 'withdrawn');
          if (open.kind === 'content') await release(open.slug);
          else await tend(open.slug);
          await prune(g.id);
          return one(open.id);
        }),
      maker,
    );

    app.route(
      `POST ${at}/unlist`,
      async (ctx) => {
        const g = await owned(ctx);
        ctx.require('game.delete', g);
        if (!g.slug || !g.listed) throw new HttpError(409, "This game isn't listed");
        const slug = g.slug;
        await store.tx(async () => {
          if (await listings.withheld(slug))
            throw new HttpError(
              409,
              'A moderator unlisted this game, so only a moderator can move it',
            );
          await listings.unlist(slug);
        });
        return publishing.game(g.id);
      },
      maker,
    );

    // Reviewers

    const reviewer = { allow: 'moderate' as const };
    const find = async (id: string) => {
      const r = await get(id);
      if (!r) throw new HttpError(404, 'That submission was not found');
      return r;
    };

    app.route(
      'GET /api/review',
      async (): Promise<ReviewQueue> => ({
        open: await show(
          await store.all<Row>(
            `SELECT ${COLS} FROM review_submissions WHERE status = 'open' ORDER BY submitted LIMIT ?`,
            BUDGET.review.queue,
          ),
        ),
        recent: await show(
          await store.all<Row>(
            `SELECT ${COLS} FROM review_submissions WHERE status NOT IN ('open', 'withdrawn')
             ORDER BY decided DESC NULLS LAST LIMIT ?`,
            BUDGET.review.queue,
          ),
        ),
      }),
      reviewer,
    );

    app.route(
      'GET /api/review/:id',
      async ({ params }): Promise<ReviewDetail> => {
        const before = await find(params.id);
        const files = await listings.source(before.game, before.number);
        const r = await find(params.id);
        const v = await listings.version(r.game, r.number);
        const g = await publishing.game(r.game);
        if (!v || !g) throw new HttpError(404, 'That submission was not found');
        const days = await covered(r);
        const listing = r.kind === 'game' ? await app.services.find(DISCOVERY)?.get(r.game) : null;
        return {
          ...(await show([r]))[0],
          detail: v.detail,
          live: g.live,
          listed: !!g.listed,
          reset: !!r.reset,
          checks: JSON.parse(r.checks),
          layout: r.layout ? JSON.parse(r.layout) : null,
          files,
          content: days,
          stamp: stampOf(days),
          ...(listing ? { listing } : {}),
          playthrough: r.playthrough ? JSON.parse(r.playthrough) : null,
          earlier: await show(
            await store.all<Row>(
              `SELECT ${COLS} FROM review_submissions WHERE game = ? AND id != ?
               AND status NOT IN ('open', 'withdrawn') ORDER BY decided DESC NULLS LAST LIMIT 10`,
              r.game,
              r.id,
            ),
          ),
        };
      },
      reviewer,
    );

    app.route(
      'POST /api/review/:id/scan',
      async ({ params }) => {
        const r = await find(params.id);
        return scanBuild(r.game, r.number);
      },
      reviewer,
    );

    app.route(
      'POST /api/review/:id',
      async (ctx) => {
        const o = body<ReviewDecision>(await ctx.body());
        const decision = o.decision as Decision;
        if (!DECISIONS.includes(decision)) throw new HttpError(400, 'Choose a decision');
        const reply = text(o.reply, 'The note');
        if (decision !== 'approved' && !reply) throw new HttpError(400, 'Tell the maker why');
        return store.tx(async () => {
          const r = await find(ctx.params.id);
          await guard(r.game);
          if (r.status !== 'open') throw new HttpError(409, 'This submission is already closed');
          const days = await covered(r);
          if ((o.stamp !== undefined || days.length) && o.stamp !== stampOf(days))
            throw new HttpError(409, 'The daily content changed. Look at it again.');
          if (decision === 'approved') {
            const v = await listings.version(r.game, r.number);
            if (!v) throw new HttpError(404, 'That version was not found');
            if (r.kind === 'game') {
              const checked = Array.isArray(o.checked) ? o.checked : [];
              if (!Object.keys(CHECKLIST).every((k) => checked.includes(k as never)))
                throw new HttpError(400, 'Confirm every item on the checklist first');
              const owner = await people.get(r.owner);
              if (
                !owner ||
                !can({ ...owner, terms: undefined }, 'game.submit', { ownerId: r.owner })
              )
                throw new HttpError(409, 'This maker can no longer publish');
              await close(r.id, decision, reply);
              await approve(v, days, !!r.reset);
              await app.services.find(DISCOVERY)?.confirm(r.game, o.seen);
            } else {
              if (v.detail.hidden) throw new HttpError(409, 'Restore this game first');
              await close(r.id, decision, reply);
              await putAll(r.slug, days);
            }
          } else {
            await close(r.id, decision, reply);
            if (r.kind === 'content') await release(r.slug);
          }
          await prune(r.game);
          await tend(r.slug);
          return one(r.id);
        });
      },
      reviewer,
    );

    app.route(
      'POST /api/games/:slug/delist',
      async (ctx) => {
        const reply = text(body<Delist>(await ctx.body()).reply, 'The reason');
        if (!reply) throw new HttpError(400, 'Tell the maker why');
        return store.tx(async () => {
          const g = await publishing.game(ctx.params.slug);
          const v = g?.slug === ctx.params.slug ? await listings.version(g.id) : null;
          if (!v) throw new HttpError(404, 'That game was not found');
          await listings.unlist(v.detail.slug, true);
          return one(await insert(v, { kind: 'game', update: true, status: 'delisted', reply }));
        });
      },
      reviewer,
    );

    app.route(
      'POST /api/games/:slug/unlisted',
      async ({ params, body: read }) => {
        const { on } = body<SetUnlisted>(await read());
        if (typeof on !== 'boolean') throw new HttpError(400, 'Say whether to unlist the game');
        await listings.setUnlisted(params.slug, on);
        return { ok: true };
      },
      { ...reviewer, bodyBytes: 1024 },
    );

    // Lets tests and local development skip review.
    if (app.config.dev)
      app.route(
        'POST /api/dev/list/:slug',
        async ({ params }) =>
          store.tx(async () => {
            const g = await publishing.game(params.slug);
            const v = g && (await listings.version(g.id));
            if (!v) throw new HttpError(404, 'That game was not found');
            await listings.approve(v.game, v.number);
            return { ok: true };
          }),
        { allow: 'game.create' },
      );
  },
});
