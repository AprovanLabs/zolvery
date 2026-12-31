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
import { DISCOVERY } from '../discovery/service';
import { dailyOf, fillingOf } from '../matches/content';
import { entryTableSql } from '../matches/schema';
import { INFO, type InfoRow } from '../matches/series';
import { MATCHES } from '../matches/service';
import { body, namer, serializer } from '../matches/shared';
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

    const get = (id: string) =>
      store.get<Full>('SELECT * FROM review_submissions WHERE id = ?', id);
    const openOf = (game: string) =>
      store.get<Row>(
        `SELECT ${COLS} FROM review_submissions WHERE game = ? AND status = 'open'`,
        game,
      );
    const latestOf = (game: string) =>
      store.get<Row>(
        `SELECT ${COLS} FROM review_submissions WHERE game = ? AND status != 'withdrawn'
         ORDER BY CASE WHEN status = 'open' THEN 1 ELSE 0 END DESC, COALESCE(decided, submitted) DESC,
         seq DESC, id DESC LIMIT 1`,
        game,
      );
    const lastPlay = (game: string): Playthrough | null => {
      const r = store.get<{ playthrough: string }>(
        `SELECT playthrough FROM review_submissions WHERE game = ? AND playthrough IS NOT NULL
         ORDER BY ${NEWEST} LIMIT 1`,
        game,
      );
      return r ? JSON.parse(r.playthrough) : null;
    };

    function show(rows: Row[]): Submission[] {
      const name = namer(
        app,
        rows.map((r) => r.owner),
      );
      return rows.map((r) => ({
        id: r.id,
        game: r.game,
        slug: r.slug,
        name: r.name,
        icon: listings.version(r.game, r.number)?.detail.icon ?? null,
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
    const one = (id: string) => show([get(id)!])[0];

    function prune(game: string) {
      store.run(
        `DELETE FROM review_submissions WHERE game = ? AND status != 'open' AND id NOT IN
         (SELECT id FROM review_submissions WHERE game = ? AND status != 'open'
          ORDER BY ${NEWEST} LIMIT ?)`,
        game,
        game,
        BUDGET.review.kept,
      );
      // Only the latest playthrough is ever used again.
      store.run(
        `UPDATE review_submissions SET playthrough = NULL WHERE game = ? AND status != 'open'
         AND playthrough IS NOT NULL AND id != (SELECT id FROM review_submissions
         WHERE game = ? AND playthrough IS NOT NULL ORDER BY ${NEWEST} LIMIT 1)`,
        game,
        game,
      );
    }

    function insert(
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
      store.run(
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
      prune(v.game);
      return id;
    }

    const close = (id: string, status: ReviewStatus, reply = '') => {
      store.run(
        `UPDATE review_submissions SET status = ?, reply = ?, decided = ?, content = '[]' WHERE id = ?`,
        status,
        reply,
        Date.now(),
        id,
      );
    };

    // Daily content

    const waits = (slug: string, d: DailyContent) =>
      fill.fillable(slug, d.day, fillingOf(d, { any: true, held: true }));
    const held = (slug: string, from = '', to = FOREVER): DailyContent[] =>
      store
        .all<InfoRow & { content: string }>(
          `SELECT ${INFO}, content FROM review_held WHERE ${HELD} AND key BETWEEN ? AND ? ORDER BY key`,
          slug,
          from,
          to,
        )
        .map(dailyOf)
        .filter((d) => waits(slug, d));
    const hold = (slug: string, day: string, value: Json, info: EntryInfo = {}) =>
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
    const putAll = (slug: string, days: DailyContent[]) => {
      for (const d of [...days].reverse()) content.put(slug, d.day, d.content, d);
      release(slug);
    };
    const release = (slug: string) => store.run('DELETE FROM review_held WHERE game = ?', slug);

    /** Keeps one review open exactly while content waits. */
    function tend(slug: string) {
      const g = publishing.game(slug);
      if (!g) return;
      const open = openOf(g.id);
      const waiting = held(slug).length > 0;
      if (waiting && !open) {
        const v = listings.version(g.id);
        if (v) insert(v, { kind: 'content', update: true });
      } else if (!waiting && open?.kind === 'content') close(open.id, 'withdrawn');
    }

    fill.claim({
      waiting: true,
      has: (slug, day) =>
        !!store.get(`SELECT 1 FROM review_held WHERE ${HELD} AND key = ?`, slug, day),
    });
    content.hold({
      keep(actor, game, day, value, info) {
        if (game.ownerId === null || listings.listedAt(game.slug) === null) return false;
        if (can(actor, 'moderate')) {
          store.tx(() => {
            store.run(`DELETE FROM review_held WHERE ${HELD} AND key = ?`, game.slug, day);
            tend(game.slug);
          });
          return false;
        }
        store.tx(() => {
          hold(game.slug, day, value, info);
          const all = held(game.slug);
          if (all.length > REVIEW_LIMITS.days || oversize(all)) throw tooMuch();
          tend(game.slug);
        });
        return true;
      },
      list: held,
      drop: (slug, day) =>
        store.tx(() => {
          const { changes } = store.run(
            `DELETE FROM review_held WHERE ${HELD} AND key = ?`,
            slug,
            day,
          );
          if (changes) tend(slug);
          return changes > 0;
        }),
    });

    /** The content a decision on `r` would put in front of players. */
    function covered(r: Full): DailyContent[] {
      if (r.status !== 'open') return [];
      if (r.is_update) return held(r.slug);
      // Days the maker removed since stay removed.
      return (JSON.parse(r.content) as DailyContent[]).filter(
        (d) =>
          fill.fillable(r.slug, d.day, fillingOf(d, { any: true, fresh: true })) &&
          content.get(r.slug, d.day) !== null,
      );
    }

    /** Lists a private game with only the content that was reviewed. */
    function approve(v: StoredVersion, days: DailyContent[], reset: boolean) {
      const slug = v.detail.slug;
      const first = listings.listedAt(slug) === null;
      listings.approve(v.game, v.number, reset);
      if (first) {
        for (const d of content.replace(slug, days)) hold(slug, d.day, d.content, d);
      } else putAll(slug, days);
    }

    listings.onChange((slug, listed) => {
      if (listed) return;
      putAll(slug, held(slug));
      store.run(
        `UPDATE review_submissions SET status = 'withdrawn', decided = ?, content = '[]'
         WHERE slug = ? AND status = 'open'`,
        Date.now(),
        slug,
      );
    });
    publishing.onRetire((slug) => {
      store.run('DELETE FROM review_submissions WHERE slug = ?', slug);
      release(slug);
    });
    people.onDelete((id) => {
      store.run('DELETE FROM review_submissions WHERE owner = ?', id);
    });
    app.every(3600_000, () => {
      const stale = new Set<string>();
      store.tx(() => {
        for (const r of store.all<{ game: string; key: string; backfill: number }>(
          "SELECT game, key, backfill FROM review_held WHERE series = 'daily'",
        )) {
          const how = fillingOf(r.backfill ? { backfill: true } : {}, { any: true, held: true });
          if (fill.fillable(r.game, r.key, how)) continue;
          store.run(`DELETE FROM review_held WHERE ${HELD} AND key = ?`, r.game, r.key);
          stale.add(r.game);
        }
        for (const game of stale) tend(game);
      });
    });

    // Makers

    const maker = { allow: 'game.create' as const, token: true };
    const owned = (ctx: Ctx, action: Action = 'game.edit'): MakerGame => {
      const g = publishing.game(ctx.params.id);
      if (!g || g.id !== ctx.params.id || !can(ctx.actor, 'game.edit', g))
        throw new HttpError(404, 'That game was not found');
      ctx.require(action, g);
      return g;
    };
    const upcoming = (slug: string | null) => (slug ? content.pending(slug) : []);
    // The scan asks for content that will be live.
    const sampleOf = (days: DailyContent[]) => days.filter((d) => !d.backfill);

    async function scanBuild(game: string, n?: number): Promise<ScanBuild> {
      const built = await listings.scanFrame(game, n);
      const slug = publishing.game(game)?.slug ?? null;
      const next = takesContent(built.manifest)
        ? (slug && held(slug)[0]) || upcoming(slug)[0] || null
        : null;
      return { ...built, playthrough: lastPlay(game), content: next };
    }

    const at = '/api/maker/games/:id';

    app.route(
      'GET /api/maker/reviews',
      ({ actor }): Record<string, Submission> => {
        const rows = publishing.games(actor.id!).flatMap((g) => latestOf(g.id) ?? []);
        return Object.fromEntries(show(rows).map((s) => [s.game, s]));
      },
      maker,
    );

    app.route(
      `GET ${at}/review`,
      (ctx): ReviewState => {
        const g = owned(ctx);
        const asked = versionNumber(ctx.url.searchParams.get('version'));
        if (asked !== undefined && !listings.version(g.id, asked))
          throw new HttpError(404, 'That version was not found');
        const number = asked ?? listings.matching(g.id);
        const latest = latestOf(g.id);
        return {
          listed: !!g.listed,
          ...(g.unlisted ? { unlisted: true as const } : {}),
          latest: latest ? show([latest])[0] : null,
          players: g.slug ? invites.count(g.slug) : 0,
          number,
          current: !!g.listed && number !== null && number === g.live,
          held: g.slug ? held(g.slug).length : 0,
        };
      },
      maker,
    );

    app.route(`POST ${at}/scan`, async (ctx) => {
      owned(ctx);
      const { number } = body<{ number: number }>(await ctx.body());
      const g = owned(ctx);
      scans(g.ownerId);
      return scanBuild(g.id, versionNumber(number) ?? listings.matching(g.id) ?? undefined);
    });

    const room = (g: MakerGame) => {
      if (openOf(g.id)?.kind === 'game')
        throw new HttpError(409, 'This game is already waiting for review');
      const { n } = store.get<{ n: number }>(
        `SELECT COUNT(*) AS n FROM review_submissions WHERE owner = ? AND status = 'open' AND kind = 'game'`,
        g.ownerId,
      )!;
      if (n >= REVIEW_LIMITS.open)
        throw new HttpError(
          409,
          `You can have ${REVIEW_LIMITS.open} games waiting for review at a time`,
        );
    };

    app.route(
      `POST ${at}/submit`,
      async (ctx): Promise<SubmitResult> => {
        owned(ctx, 'game.submit');
        const o = body<SubmitRequest>(await ctx.body());
        const note = text(o.note, 'The note');
        const asked = versionNumber(o.number);
        const layout = readLayout(o.layout);
        const given = (o.playthrough ?? null) as Playthrough | null;
        if (given && (typeof given !== 'object' || !Array.isArray(given.moves)))
          throw new HttpError(400, 'Invalid playthrough');
        return serial(ctx.actor.id!, async () => {
          const g = owned(ctx, 'game.submit');
          room(g);
          if (asked === undefined && publishing.draft(g.id)?.seq !== o.seq)
            throw new HttpError(409, 'This draft changed somewhere else. Reload to see it.');
          const number = asked ?? listings.matching(g.id) ?? undefined;
          if (g.listed && number !== undefined) {
            if (number === g.live) throw new HttpError(409, 'That version is already listed');
            if (listings.version(g.id, number)?.approved)
              throw new HttpError(409, 'That version is approved. Make it live from Versions.');
          }
          scans(g.ownerId);

          const days = g.listed ? held(g.slug!) : upcoming(g.slug);
          if (oversize(days)) throw tooMuch();
          // An update may be checked against content already approved.
          const sample = sampleOf(days).length ? sampleOf(days) : sampleOf(upcoming(g.slug));
          const play = given ?? lastPlay(g.id);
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
          const id = store.tx(() => {
            const now = owned(ctx, 'game.submit');
            room(now);
            if (!!now.listed !== !!g.listed)
              throw new HttpError(409, 'This game changed meanwhile. Try again.');
            const waiting = openOf(g.id);
            // Content waiting for review joins this one.
            if (waiting) store.run('DELETE FROM review_submissions WHERE id = ?', waiting.id);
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
          return { ok: true, submission: one(id), report };
        });
      },
      maker,
    );

    app.route(
      `POST ${at}/withdraw`,
      (ctx) =>
        store.tx(() => {
          const g = owned(ctx);
          const open = openOf(g.id);
          if (!open) throw new HttpError(409, 'Nothing is waiting for review');
          close(open.id, 'withdrawn');
          if (open.kind === 'content') release(open.slug);
          else tend(open.slug);
          prune(g.id);
          return one(open.id);
        }),
      maker,
    );

    app.route(
      `POST ${at}/unlist`,
      (ctx) => {
        const g = owned(ctx);
        ctx.require('game.delete', g);
        if (!g.slug || !g.listed) throw new HttpError(409, "This game isn't listed");
        if (g.unlisted)
          throw new HttpError(
            409,
            'A moderator unlisted this game, so only a moderator can move it',
          );
        listings.unlist(g.slug);
        return publishing.game(g.id);
      },
      maker,
    );

    // Reviewers

    const reviewer = { allow: 'moderate' as const };
    const find = (id: string) => {
      const r = get(id);
      if (!r) throw new HttpError(404, 'That submission was not found');
      return r;
    };

    app.route(
      'GET /api/review',
      (): ReviewQueue => ({
        open: show(
          store.all<Row>(
            `SELECT ${COLS} FROM review_submissions WHERE status = 'open' ORDER BY submitted LIMIT ?`,
            BUDGET.review.queue,
          ),
        ),
        recent: show(
          store.all<Row>(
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
        const before = find(params.id);
        const files = await listings.source(before.game, before.number);
        const r = find(params.id);
        const v = listings.version(r.game, r.number);
        const g = publishing.game(r.game);
        if (!v || !g) throw new HttpError(404, 'That submission was not found');
        const days = covered(r);
        const listing = r.kind === 'game' ? app.services.find(DISCOVERY)?.get(r.game) : null;
        return {
          ...show([r])[0],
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
          earlier: show(
            store.all<Row>(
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
      ({ params }) => {
        const r = find(params.id);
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
        return store.tx(() => {
          const r = find(ctx.params.id);
          if (r.status !== 'open') throw new HttpError(409, 'This submission is already closed');
          const days = covered(r);
          if ((o.stamp !== undefined || days.length) && o.stamp !== stampOf(days))
            throw new HttpError(409, 'The daily content changed. Look at it again.');
          if (decision === 'approved') {
            const v = listings.version(r.game, r.number);
            if (!v) throw new HttpError(404, 'That version was not found');
            if (r.kind === 'game') {
              const checked = Array.isArray(o.checked) ? o.checked : [];
              if (!Object.keys(CHECKLIST).every((k) => checked.includes(k as never)))
                throw new HttpError(400, 'Confirm every item on the checklist first');
              const owner = people.get(r.owner);
              if (
                !owner ||
                !can({ ...owner, terms: undefined }, 'game.submit', { ownerId: r.owner })
              )
                throw new HttpError(409, 'This maker can no longer publish');
              close(r.id, decision, reply);
              approve(v, days, !!r.reset);
              app.services.find(DISCOVERY)?.confirm(r.game, o.seen);
            } else {
              if (v.detail.hidden) throw new HttpError(409, 'Restore this game first');
              close(r.id, decision, reply);
              putAll(r.slug, days);
            }
          } else {
            close(r.id, decision, reply);
            if (r.kind === 'content') release(r.slug);
          }
          prune(r.game);
          tend(r.slug);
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
        return store.tx(() => {
          const g = publishing.game(ctx.params.slug);
          const v = g?.slug === ctx.params.slug ? listings.version(g.id) : null;
          if (!v) throw new HttpError(404, 'That game was not found');
          listings.unlist(v.detail.slug, true);
          return one(insert(v, { kind: 'game', update: true, status: 'delisted', reply }));
        });
      },
      reviewer,
    );

    app.route(
      'POST /api/games/:slug/unlisted',
      async ({ params, body: read }) => {
        const { on } = body<SetUnlisted>(await read());
        if (typeof on !== 'boolean') throw new HttpError(400, 'Say whether to unlist the game');
        listings.setUnlisted(params.slug, on);
        return { ok: true };
      },
      { ...reviewer, bodyBytes: 1024 },
    );

    // Lets tests and local development skip review.
    if (app.config.dev)
      app.route(
        'POST /api/dev/list/:slug',
        ({ params }) =>
          store.tx(() => {
            const g = publishing.game(params.slug);
            const v = g && listings.version(g.id);
            if (!v) throw new HttpError(404, 'That game was not found');
            listings.approve(v.game, v.number);
            return { ok: true };
          }),
        { allow: 'game.create' },
      );
  },
});
