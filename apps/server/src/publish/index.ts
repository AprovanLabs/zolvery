import { randomBytes } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { CompileError, type GameSource } from 'zolvery/compile';
import {
  type Checked,
  checkGame,
  decodeSource,
  type ExtraCheck,
  previewGame,
  problemsOf,
  type ScanOptions,
  TEST_TICKS,
  templateFor,
} from 'zolvery/maker';
import {
  type Action,
  type Actor,
  type BoardRestart,
  type CheckReport,
  type CreateGame,
  type Credit,
  can,
  type Draft,
  formerSlugs,
  guessName,
  iconOf,
  type MadeLive,
  type MakerGame,
  type PreviewResult,
  type PublishRequest,
  type PublishResult,
  type RemixInfo,
  restartedBoards,
  type SaveDraft,
  type Saved,
  type SourceFiles,
  sourceProblem,
  type VersionInfo,
  type VersionSource,
} from 'zolvery/platform';
import type { Executor, Manifest } from 'zolvery/runtime';
import { BOARDS } from '../boards/service';
import { type App, defineFeature, PLAYERS, seenBy } from '../core/app';
import { BUDGET } from '../core/config';
import { type Ctx, fileBody, type Handler, HttpError, iconReply, Reply } from '../core/http';
import { limiter, serial } from '../core/limit';
import { PREVIEW_DIR } from '../core/storage';
import { MATCHES } from '../matches/service';
import { makerCatalog, openPreviews } from './catalog';
import { createCompiler, createGate } from './compiler';
import {
  draftIcon,
  type GameRow,
  MIGRATIONS,
  makerDb,
  makerIcon,
  newId,
  serialize,
  sha,
  toMakerGame,
  toVersion,
  type VersionRow,
} from './db';
import { LISTINGS, PUBLISHING, type Published, type StoredVersion } from './service';

const MAX_GAMES = 50;
const MAX_VERSIONS = 100;
const REMOVED_PARENT: Credit = { slug: '', name: 'a removed game', author: 'a former maker' };

const failed = (e: unknown): Checked => {
  const problems = problemsOf(e);
  return {
    game: null,
    report: {
      ok: false,
      checks: [{ id: 'build', title: 'Builds', status: 'fail', detail: problems[0]?.message }],
      tests: [],
      problems,
    },
  };
};

function decode(files: unknown): GameSource {
  try {
    return decodeSource(files);
  } catch (e) {
    if (e instanceof CompileError) throw new HttpError(400, e.message);
    throw e;
  }
}

const short = (v: unknown, max: number, what: string) => {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string' || v.length > max)
    throw new HttpError(400, `${what} can be at most ${max} characters`);
  return v.trim();
};

async function read<T>(ctx: Ctx): Promise<Partial<T>> {
  const body = await ctx.body();
  if (typeof body !== 'object' || body === null || Array.isArray(body))
    throw new HttpError(400, 'Send a JSON object');
  return body;
}

export const slugify = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, 40)
    .replace(/-+$/, '') || 'game';

export default defineFeature({
  name: 'publish',
  after: ['auth', 'boards', 'matches'],
  migrations: MIGRATIONS,
  async setup(app: App) {
    const { store, config } = app;
    // A folder of its own, so removing unused ones can't touch other features' files.
    const blobs = app.blobs('published');
    const people = app.services.get(PLAYERS);
    const boards = app.services.get(BOARDS);
    const matches = app.services.get(MATCHES);
    const db = makerDb(store);
    const base = app.catalog;
    const compiler = createCompiler(join(config.distDir, 'kit.json'));
    // One set of checks at a time, so makers can't crowd out live matches.
    const checking = createGate({ queue: 4, waitMs: BUDGET.compile.checkMs });
    const previews = await openPreviews(
      app.blobs(PREVIEW_DIR),
      BUDGET.compile.previews,
      BUDGET.compile.previewMs,
    );
    app.onClose(async () => {
      checking.close();
      compiler.close();
      await previews.close();
    });

    const extra: ExtraCheck[] = [];
    const listeners: ((p: Published) => void)[] = [];
    const retirers: ((slug: string) => void)[] = [];
    const testExecutor: Executor = {
      run: (p, a) => app.rules.run(p, a, { ticks: TEST_TICKS }),
    };

    // Source is read once a job's turn comes, so waiting jobs hold none.
    const stored = (id: string) => () => decode(JSON.parse(db.files(id)));
    const check = (owner: string, files: () => GameSource, scan?: ScanOptions): Promise<Checked> =>
      checking.run(owner, () =>
        compiler
          // `checking` bounds these, so a check may wait beside the same maker's preview.
          .run('checks', (kit, compiled) =>
            checkGame(files(), kit, app.rules, {
              testExecutor,
              compiled,
              extra,
              owner,
              frameBytes: BUDGET.compile.frameBytes,
              limits: { ms: BUDGET.compile.checkMs },
              unknownRankings: boards.unknown,
              scan,
            }),
          )
          .catch(failed),
      );

    let gated = false;
    const built = await base.list();
    const house = new Set(built.map((g) => g.slug));
    // A renamed first-party game stays unlisted.
    store.tx(() => {
      for (const [old, slug] of formerSlugs(built)) {
        store.run(
          `UPDATE unlisted_games SET slug = ? WHERE slug = ?
           AND NOT EXISTS (SELECT 1 FROM unlisted_games WHERE slug = ?)`,
          slug,
          old,
          slug,
        );
        store.run('DELETE FROM unlisted_games WHERE slug = ?', old);
        store.run('UPDATE maker_games SET parent_slug = ? WHERE parent_slug = ?', slug, old);
      }
    });
    // Bounded by `BUDGET.review.unlisted`.
    let away = new Set(db.unlisted());
    const isAway = (slug: string) => gated && away.has(slug);
    const catalog = makerCatalog(
      base,
      db,
      blobs,
      previews,
      config.frameOrigin,
      (ids) => people.names(ids),
      () => gated,
      built,
      isAway,
    );
    app.catalog = catalog;
    const mine = (g: GameRow): MakerGame => {
      const out = toMakerGame(g);
      if (!gated) return out;
      const urls = g.live_version && catalog.files?.urls(g.live_version);
      return { ...out, listed: g.listed !== null, icon: urls ? makerIcon(g, urls.icon) : out.icon };
    };
    const info = (v: VersionRow, live: number | null): VersionInfo =>
      gated ? { ...toVersion(v, live), approved: !!v.approved } : toVersion(v, live);

    const draftOf = (g: GameRow): Draft => ({
      ...mine(g),
      seq: g.seq,
      files: JSON.parse(db.files(g.id)),
      ...(g.live ? { boards: db.boards(g.id) } : {}),
    });

    const create = (actor: Actor, files: SourceFiles, name?: string, parent?: Credit) => {
      decode(files);
      const json = serialize(files);
      const id = newId();
      const now = Date.now();
      store.tx(() => {
        if (!people.get(actor.id!)) throw new HttpError(401, 'Sign in first');
        const { n } = store.get<{ n: number }>(
          'SELECT COUNT(*) AS n FROM maker_games WHERE owner = ?',
          actor.id,
        )!;
        const most = actor.maker ? MAX_GAMES : BUDGET.compile.drafts;
        if (n >= most) throw new HttpError(409, `You can keep at most ${most} games`);
        store.run(
          `INSERT INTO maker_games (id, owner, name, parent, parent_slug, files, digest, draft_icon, created, updated)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          id,
          actor.id,
          name || guessName(files) || 'Untitled game',
          parent ? JSON.stringify(parent) : null,
          parent?.slug ?? null,
          json,
          sha(json),
          iconOf(files) ? 1 : 0,
          now,
          now,
        );
      });
      return draftOf(db.game(id)!);
    };

    /** Starts over every board any version declared, so restoring one can't bring old results back. */
    const resetBoards = (g: GameRow) => {
      const ids = new Set<string>();
      for (const v of db.versions(g.id))
        for (const b of (JSON.parse(v.manifest) as Manifest).boards) ids.add(b.id);
      for (const id of ids) boards.reset(g.slug!, id);
      matches.unrank(g.slug!);
    };

    const goLive = (g: GameRow, v: VersionRow, reset: boolean): BoardRestart[] => {
      const before = g.live ? db.version(g.id, g.live)! : null;
      const manifest: Manifest = JSON.parse(v.manifest);
      store.run('UPDATE maker_games SET live = ? WHERE id = ?', v.number, g.id);
      const restarted = reset ? [] : restartedBoards(db.boards(g.id), manifest.boards);
      if (reset) resetBoards(g);
      if (restarted.length) {
        for (const b of restarted) boards.reset(g.slug!, b.id);
        // Open matches would score under the old definition.
        matches.unrank(g.slug!);
      }
      db.keepBoards(g.id, manifest.boards);
      const event: Published = {
        game: g.id,
        slug: g.slug!,
        ownerId: g.owner,
        number: v.number,
        version: v.version,
        manifest,
        previous: before && { version: before.version, manifest: JSON.parse(before.manifest) },
        reset,
        restarted,
      };
      for (const l of listeners) l(event);
      return restarted;
    };
    const noted = (restarted: BoardRestart[]) => (restarted.length ? { restarted } : {});

    // Writing blobs and removing unused ones never overlap.
    const withBlobs = serial();
    // Whatever no version uses goes, including what an interrupted deletion left behind.
    let sweeping: Promise<void> | null = null;
    const sweep = () => {
      sweeping ??= withBlobs(() => {
        sweeping = null;
        return blobs.sweep(db.used);
      }).catch((e) => console.error(e));
      return sweeping;
    };
    await sweep();
    app.every(3600_000, sweep);
    app.onClose(() => withBlobs(async () => {}));
    /**
     * Runs before games are deleted. Their slugs are never reused, since other
     * features key data by slug. Remixes by others lose the parent's name and author.
     */
    const retire = (where: 'id' | 'owner', key: string) => {
      const gone = store.all<{ slug: string }>(
        `SELECT slug FROM maker_games WHERE ${where} = ? AND slug IS NOT NULL`,
        key,
      );
      for (const { slug } of gone) {
        store.run('DELETE FROM unlisted_games WHERE slug = ?', slug);
        away.delete(slug);
        matches.drop(slug);
        for (const r of retirers) r(slug);
      }
      const remixes = store.all<{ id: string; parent: string | null }>(
        `SELECT id, parent FROM maker_games
         WHERE parent_slug IN (SELECT slug FROM maker_games WHERE ${where} = ?)`,
        key,
      );
      for (const { id, parent } of remixes) {
        const credit = parent === null ? null : { ...JSON.parse(parent), ...REMOVED_PARENT };
        store.run(
          'UPDATE maker_games SET parent_slug = NULL, parent = ? WHERE id = ?',
          credit && JSON.stringify(credit),
          id,
        );
      }
      store.run(
        `INSERT INTO maker_retired (slug) SELECT slug FROM maker_games WHERE ${where} = ? AND slug IS NOT NULL`,
        key,
      );
    };

    const save = (g: GameRow, files: SourceFiles): Saved => {
      const json = serialize(files);
      const digest = sha(json);
      const now = Date.now();
      store.run(
        `UPDATE maker_games SET files = ?, digest = ?, draft_icon = ?, seq = seq + 1, updated = ?, name = ?
         WHERE id = ?`,
        json,
        digest,
        iconOf(files) ? 1 : 0,
        now,
        guessName(files) ?? g.name,
        g.id,
      );
      return { seq: g.seq + 1, updatedAt: now, changed: g.live_digest !== digest };
    };

    const preview = async (g: GameRow, files: () => GameSource): Promise<PreviewResult> => {
      const built = await compiler
        .run(g.owner, (kit, compiled) => previewGame(files(), kit, app.rules, compiled))
        .catch((e) => ({ ok: false as const, problems: problemsOf(e) }));
      if ('ok' in built) return built;
      if (built.frame.html.length > BUDGET.compile.frameBytes)
        return { ok: false, problems: [{ message: 'The built game is too large' }] };
      // The game may have been deleted while it compiled.
      if (!db.game(g.id)) throw new HttpError(404, 'That game was not found');
      await previews.put(built.frame.hash, built.frame.html, built.frame.headers, {
        game: g.id,
        owner: g.owner,
      });
      return {
        ok: true,
        manifest: built.manifest,
        frame: `${config.frameOrigin ?? ''}/f/${built.frame.hash}`,
        rules: built.rules,
        keepMs: BUDGET.compile.previewMs,
      };
    };

    // Accounts without an invitation share the compiler within limits of their own.
    const minute = limiter(BUDGET.compile.draftBuilds, 60_000);
    const daily = limiter(BUDGET.compile.draftBuildsDaily, 86_400_000);
    const pace = (actor: Actor) => {
      if (actor.maker || actor.moderator) return;
      minute(actor.id!);
      daily(actor.id!);
    };

    // The rows themselves go with the player through ON DELETE CASCADE.
    people.onDelete((id) => {
      retire('owner', id);
      return () => {
        void previews.drop((c) => c.owner === id);
        void sweep();
      };
    });

    app.services.provide(PUBLISHING, {
      game(key) {
        const g = db.game(key) ?? db.bySlug(key);
        return g ? mine(g) : null;
      },
      games: (owner) => db.owned(owner).map(mine),
      draft(id) {
        const g = db.game(id);
        return g ? draftOf(g) : null;
      },
      create: (actor, files, name) => create(actor, files, name),
      save: (id, seq, files) =>
        store.tx(() => {
          const g = db.game(id);
          return g && g.seq === seq && !sourceProblem(files) ? save(g, files).seq : null;
        }),
      remove(id) {
        const g = db.game(id);
        if (!g || g.slug || db.latest(id)) return;
        store.run('DELETE FROM maker_games WHERE id = ?', id);
        void previews.drop((c) => c.game === id);
      },
      async preview(id, files) {
        const g = db.game(id);
        if (!g) throw new HttpError(404, 'That game was not found');
        const owner = people.get(g.owner);
        if (owner) pace(owner);
        const source = decode(files);
        return preview(g, () => source);
      },
      async check(owner, files) {
        const source = decode(files);
        return (await check(owner, () => source)).report;
      },
      addCheck: (c) => void extra.push(c),
      onPublish: (l) => void listeners.push(l),
      setHidden: (slug, hidden) =>
        store.run('UPDATE maker_games SET hidden = ? WHERE slug = ?', hidden ? 1 : 0, slug)
          .changes > 0,
      release(version) {
        const v = db.byVersion(version);
        const slug = v && db.game(v.game)?.slug;
        return slug ? { slug, number: v.number } : null;
      },
      onRetire: (l) => void retirers.push(l),
    });

    // Routes are open to sessions and to API tokens, whose scope `can()` enforces.
    const maker = { allow: 'draft.create' as const, token: true };
    const source = { ...maker, bodyBytes: BUDGET.compile.bodyBytes };
    const route = (spec: string, handler: Handler, options = maker) =>
      app.route(spec, handler, options);

    const owned = (ctx: Ctx, action: Action = 'draft.edit') => {
      const g = db.game(ctx.params.id);
      // Other makers' drafts don't exist as far as the caller knows.
      if (!g || !can(ctx.actor, 'draft.edit', { ownerId: g.owner }))
        throw new HttpError(404, 'That game was not found');
      ctx.require(action, { ownerId: g.owner, hidden: !!g.hidden });
      return g;
    };
    const fresh = (g: GameRow, seq: unknown) => {
      if (seq !== g.seq)
        throw new HttpError(409, 'This draft changed somewhere else. Reload to see it.');
    };
    const versionOf = (ctx: Ctx, g: GameRow) => {
      const v = db.version(g.id, Number(ctx.params.number) || 0);
      if (!v) throw new HttpError(404, 'That version was not found');
      return v;
    };

    route('GET /api/maker/me', ({ actor }) => actor);
    route('GET /api/maker/games', ({ actor }) => db.owned(actor.id!).map(mine));
    route(
      'POST /api/maker/games',
      async (ctx) => {
        const { template, files, name } = await read<CreateGame>(ctx);
        const t = templateFor(String(template ?? 'blank'));
        if (!files && !t) throw new HttpError(400, 'Unknown template');
        pace(ctx.actor);
        return create(ctx.actor, files ?? t!.files, short(name, 60, 'The name'));
      },
      source,
    );
    route('GET /api/maker/games/:id', (ctx) => draftOf(owned(ctx)));
    route('GET /api/maker/games/:id/icon', (ctx) => {
      const g = owned(ctx);
      const icon = g.draft_icon ? draftIcon(JSON.parse(db.files(g.id))) : null;
      if (!icon) throw new HttpError(404, 'That game has no icon');
      // Each save gets an address of its own.
      const exact = ctx.url.searchParams.get('v') === String(g.seq);
      return iconReply(icon, exact ? 'private, max-age=86400' : 'no-store');
    });
    route(
      'POST /api/maker/games/:id',
      async (ctx): Promise<Saved> => {
        owned(ctx);
        const { seq, files } = await read<SaveDraft>(ctx);
        const bad = sourceProblem(files);
        if (bad) throw new HttpError(400, bad);
        return store.tx(() => {
          const g = owned(ctx);
          fresh(g, seq);
          return save(g, files!);
        });
      },
      source,
    );
    route('POST /api/maker/games/:id/delete', (ctx) => {
      const held = owned(ctx);
      // Whoever may keep drafts may delete one that was never published.
      const unpublished = !held.slug && !db.latest(held.id) && ctx.actor.scope === undefined;
      if (!unpublished) ctx.require('game.delete', { ownerId: held.owner });
      const id = store.tx(() => {
        const g = owned(ctx);
        if (g.hidden) throw new HttpError(403, 'A hidden game can only be removed by a moderator');
        retire('id', g.id);
        store.run('DELETE FROM maker_games WHERE id = ?', g.id);
        return g.id;
      });
      void previews.drop((c) => c.game === id);
      void sweep();
      return { ok: true };
    });

    route('POST /api/maker/games/:id/preview', async (ctx): Promise<PreviewResult> => {
      const g = owned(ctx);
      pace(ctx.actor);
      return preview(g, stored(g.id));
    });

    route('POST /api/maker/games/:id/check', async (ctx): Promise<CheckReport> => {
      const g = owned(ctx);
      pace(ctx.actor);
      return (await check(g.owner, stored(g.id))).report;
    });

    const used = (s: string) => !!db.bySlug(s) || db.retired(s);
    const freeSlug = async (name: string) => {
      const want = slugify(name);
      const former = formerSlugs(await base.list());
      const taken = async (s: string) => used(s) || former.has(s) || !!(await base.get(s));
      if (!(await taken(want))) return want;
      for (;;) {
        const s = `${want}-${randomBytes(2).toString('hex')}`;
        if (!(await taken(s))) return s;
      }
    };

    /**
     * Checks the draft and stores it as a new version. `again` rereads the
     * game and throws when the caller may no longer do this.
     */
    async function release(
      g: GameRow,
      o: { note: string; reset: boolean; scan?: ScanOptions },
      again: () => GameRow,
    ): Promise<PublishResult> {
      const { note, reset, scan } = o;
      if (!scan && g.live_digest === g.digest && !reset)
        throw new HttpError(409, 'Nothing has changed since the live version');
      if (db.latest(g.id) >= MAX_VERSIONS)
        throw new HttpError(409, `A game can have at most ${MAX_VERSIONS} versions`);

      const { report, game } = await check(g.owner, stored(g.id), scan);
      fresh(again(), g.seq);
      if (!game) return { ok: false, report };
      const json = db.files(g.id);

      let slug = g.slug ?? (await freeSlug(game.manifest.name));
      return withBlobs(async () => {
        const writes = [
          blobs.put(json),
          blobs.put(game.rules),
          blobs.put(game.frame.html),
          game.icon ? blobs.put(game.icon.data) : null,
        ] as const;
        try {
          // Every write settles before a sweep may run.
          await Promise.allSettled(writes);
          const [src, rules, frame, icon] = await Promise.all(writes);
          return store.tx((): PublishResult => {
            const now = again();
            // The checks took a while, and the maker may have lost the role since.
            const owner = people.get(now.owner);
            if (!owner || !can(owner, 'game.publish', { ownerId: now.owner }))
              throw new HttpError(403, "You can't do that here");
            fresh(now, g.seq);
            if (!scan && now.live_digest === now.digest && !reset)
              throw new HttpError(409, 'Nothing has changed since the live version');
            if (!now.slug && used(slug)) slug = `${slug}-${randomBytes(3).toString('hex')}`;
            slug = now.slug ?? slug;
            const number = db.latest(g.id) + 1;
            const row: VersionRow = {
              game: g.id,
              number,
              // Each release gets its own id, even when the code matches another's.
              version: sha(`${g.id}:${number}:${game.version}:${g.digest}`).slice(0, 32),
              note,
              reset: reset ? 1 : 0,
              published: Date.now(),
              digest: g.digest,
              source: src,
              manifest: JSON.stringify(game.manifest),
              rules,
              frame,
              headers: JSON.stringify(game.frame.headers),
              guide: game.guide,
              icon,
              icon_type: game.icon?.type ?? null,
              approved: gated ? 0 : 1,
            };
            const cols = Object.keys(row) as (keyof VersionRow)[];
            store.run(
              `INSERT INTO maker_versions (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`,
              ...cols.map((c) => row[c]),
            );
            // A listed game keeps its approved version until this one is approved.
            if (gated && now.listed !== null)
              return { ok: true, slug, version: info(row, now.live), report };
            store.run(
              'UPDATE maker_games SET slug = ?, name = ? WHERE id = ?',
              slug,
              game.manifest.name,
              g.id,
            );
            if (!gated && now.listed === null)
              store.run('UPDATE maker_games SET listed = ? WHERE id = ?', row.published, g.id);
            const restarted = goLive({ ...now, slug }, row, reset);
            return {
              ok: true,
              slug,
              version: info(row, number),
              report,
              ...noted(restarted),
            };
          });
        } catch (e) {
          void sweep();
          throw e;
        }
      });
    }

    route('POST /api/maker/games/:id/publish', async (ctx): Promise<PublishResult> => {
      owned(ctx, 'game.publish');
      const body = await read<PublishRequest>(ctx);
      const note = short(body.note, 200, 'The note');
      const g = owned(ctx, 'game.publish');
      if (gated && g.listed !== null)
        throw new HttpError(409, 'This game is listed, so updates need review. Submit it instead.');
      // A first release has no results to clear.
      const reset = body.reset === true && !!g.live;
      fresh(g, body.seq);
      return release(g, { note, reset }, () => owned(ctx, 'game.publish'));
    });

    const need = (id: string) => {
      const g = db.game(id);
      if (!g) throw new HttpError(404, 'That game was not found');
      return g;
    };
    const storedVersion = (id: string, n?: number): StoredVersion | null => {
      const g = db.game(id);
      const number = n ?? g?.live;
      const v = g?.slug && number ? db.version(g.id, number) : undefined;
      if (!g || !v) return null;
      return {
        game: g.id,
        number: v.number,
        detail: catalog.detail(g, v),
        approved: !!v.approved,
      };
    };
    const watchers: ((slug: string, listed: boolean) => void)[] = [];
    const unlisters: ((slug: string, on: boolean) => void)[] = [];
    /** Names of games a moderator unlisted, which stay taken. */
    const awayNames = () =>
      [...away].flatMap((slug) => {
        const b = built.find((g) => g.slug === slug);
        if (b) return [{ slug, manifest: b.manifest }];
        const m = db.bySlug(slug)?.live_manifest;
        return m ? [{ slug, manifest: JSON.parse(m) as Manifest }] : [];
      });
    app.services.provide(LISTINGS, {
      listedAt: (slug) =>
        store.get<{ listed: number | null }>('SELECT listed FROM maker_games WHERE slug = ?', slug)
          ?.listed ?? null,
      onChange: (fn) => void watchers.push(fn),
      gate() {
        gated = true;
      },
      version: storedVersion,
      async source(id, n) {
        const v = db.version(id, n);
        if (!v) throw new HttpError(404, 'That version was not found');
        return sourceOf(v);
      },
      matching(id) {
        const g = db.game(id);
        if (!g) return null;
        if (g.live && g.live_digest === g.digest) return g.live;
        const last = db.version(id, db.latest(id));
        return last?.digest === g.digest ? last.number : null;
      },
      async prepare(id, { seq, number, note = '', reset = false, scan }) {
        const g = need(id);
        const others = [...(await app.catalog.list()), ...awayNames()].filter(
          (x) => x.slug !== g.slug,
        );
        const full: ScanOptions = {
          taken: others.map((x) => x.manifest.name),
          remix: !!g.parent,
          ms: BUDGET.review.scanMs,
          ticks: BUDGET.rules.ticks,
          ...scan,
        };
        if (number !== undefined) {
          const v = db.version(id, number);
          if (!v) throw new HttpError(404, 'That version was not found');
          const files = decode(await sourceOf(v));
          const { report, game } = await check(g.owner, () => files, full);
          return { report, version: game ? storedVersion(id, number) : null };
        }
        fresh(g, seq);
        const r = await release(
          g,
          { note: note.slice(0, 200), reset: reset && !!g.live, scan: full },
          () => need(id),
        );
        return { report: r.report, version: r.ok ? storedVersion(id, r.version.number) : null };
      },
      async scanFrame(id, n) {
        const g = need(id);
        const v = n === undefined ? undefined : db.version(id, n);
        if (n !== undefined && !v) throw new HttpError(404, 'That version was not found');
        const files = v ? decode(await sourceOf(v)) : stored(id)();
        const built = await compiler.run(g.owner, (kit, compiled) =>
          previewGame(files, kit, app.rules, compiled, true),
        );
        if ('ok' in built)
          throw new HttpError(422, built.problems[0]?.message ?? "It didn't build");
        if (built.frame.html.length > BUDGET.compile.frameBytes)
          throw new HttpError(422, 'The built game is too large');
        need(id);
        await previews.put(built.frame.hash, built.frame.html, built.frame.headers, {
          game: g.id,
          owner: g.owner,
        });
        const rules = (v && (await blobs.get(v.rules))?.toString()) || built.rules;
        return {
          frame: `${config.frameOrigin ?? ''}/f/${built.frame.hash}`,
          rules,
          manifest: v ? JSON.parse(v.manifest) : built.manifest,
        };
      },
      approve(id, n, reset = false) {
        store.tx(() => {
          const g = need(id);
          const v = db.version(id, n);
          if (!v || !g.slug) throw new HttpError(404, 'That version was not found');
          if (g.hidden) throw new HttpError(409, 'Restore this game before listing it');
          store.run('UPDATE maker_versions SET approved = 1 WHERE game = ? AND number = ?', id, n);
          const first = g.listed === null;
          if (!first && g.live === n) return;
          store.run(
            'UPDATE maker_games SET listed = ?, name = ? WHERE id = ?',
            g.listed ?? Date.now(),
            (JSON.parse(v.manifest) as Manifest).name,
            id,
          );
          if (reset)
            store.run('UPDATE maker_versions SET reset = 1 WHERE game = ? AND number = ?', id, n);
          goLive(g, v, first || reset);
          if (first) for (const w of watchers) w(g.slug, true);
        });
      },
      unlist(slug, revoke = false) {
        store.tx(() => {
          const g = db.bySlug(slug);
          if (!g || g.listed === null) throw new HttpError(409, "This game isn't listed");
          store.run('UPDATE maker_games SET listed = NULL WHERE id = ?', g.id);
          if (revoke) store.run('UPDATE maker_versions SET approved = 0 WHERE game = ?', g.id);
          // The game is private now, and only another review lists it.
          store.run('DELETE FROM unlisted_games WHERE slug = ?', slug);
          away.delete(slug);
          for (const w of watchers) w(slug, false);
        });
      },
      withheld(slug) {
        if (!isAway(slug)) return null;
        const g = house.has(slug) ? null : db.bySlug(slug);
        return {
          ownerId: g?.owner ?? null,
          hidden: !!g?.hidden,
          private: true,
          unlisted: true,
        };
      },
      unlisted: () => (gated ? db.unlisted() : []),
      setUnlisted(slug, on) {
        if (!gated) throw new HttpError(409, "Games can't be unlisted here");
        store.tx(() => {
          if (away.has(slug) === on) return;
          if (on) {
            if (!house.has(slug)) {
              const g = db.bySlug(slug);
              if (!g?.live) throw new HttpError(404, 'That game was not found');
              if (g.listed === null) throw new HttpError(409, "This game isn't listed");
            }
            const most = BUDGET.review.unlisted;
            if (away.size >= most)
              throw new HttpError(409, `At most ${most} games can be unlisted. Relist one first.`);
            store.run(
              'INSERT INTO unlisted_games (slug, at) VALUES (?, ?) ON CONFLICT DO NOTHING',
              slug,
              Date.now(),
            );
          } else store.run('DELETE FROM unlisted_games WHERE slug = ?', slug);
          away = new Set(db.unlisted());
          try {
            for (const u of unlisters) u(slug, on);
          } catch (e) {
            if (on) away.delete(slug);
            else away.add(slug);
            throw e;
          }
        });
      },
      onUnlist: (fn) => void unlisters.push(fn),
    });

    route('GET /api/maker/games/:id/versions', (ctx) => {
      const g = owned(ctx);
      const held = db.boards(g.id);
      return db.versions(g.id).map((v): VersionInfo => {
        const restarts = restartedBoards(held, (JSON.parse(v.manifest) as Manifest).boards);
        return { ...info(v, g.live), ...(restarts.length ? { restarts } : {}) };
      });
    });
    const sourceOf = async (v: VersionRow): Promise<SourceFiles> => {
      const data = await blobs.get(v.source);
      if (!data) throw new HttpError(404, 'The source of that version is missing');
      return JSON.parse(data.toString());
    };
    route('GET /api/maker/games/:id/versions/:number', async (ctx): Promise<VersionSource> => {
      const g = owned(ctx);
      const v = versionOf(ctx, g);
      return { ...info(v, g.live), files: await sourceOf(v) };
    });
    route('POST /api/maker/games/:id/versions/:number/live', (ctx) =>
      store.tx((): MadeLive => {
        const g = owned(ctx, 'game.publish');
        const v = versionOf(ctx, g);
        if (gated && g.listed !== null && !v.approved)
          throw new HttpError(409, 'That version needs review before it can go live');
        const restarted = v.number !== g.live ? goLive(g, v, false) : [];
        return { ...info(v, v.number), ...noted(restarted) };
      }),
    );

    // Remix

    const builtSource = (version: string) => join(config.distDir, 'games', version, 'source.json');
    const remixable = async (slug: string, actor: Actor) => {
      const found = await app.catalog.get(slug);
      const game = found && seenBy(app, actor, found);
      if (!game || (game.private && !can(actor, 'game.view', game)))
        throw new HttpError(404, 'That game was not found');
      return game;
    };
    app.route('GET /api/remix/:slug', async ({ params, require, actor }): Promise<RemixInfo> => {
      const game = await remixable(params.slug, actor);
      require('game.view', game);
      const available =
        !game.private &&
        (!!db.byVersion(game.version) ||
          !!(await stat(builtSource(game.version)).catch(() => null)));
      const mine = can(actor, 'draft.edit', game) ? db.bySlug(game.slug)?.id : undefined;
      return { available, ...(mine ? { mine } : {}) };
    });
    route('POST /api/remix/:slug', async ({ params, actor, require }) => {
      const game = await remixable(params.slug, actor);
      require('game.remix', game);
      pace(actor);
      const v = db.byVersion(game.version);
      const files: SourceFiles = v
        ? await sourceOf(v)
        : JSON.parse(
            await readFile(builtSource(game.version), 'utf8').catch(() => {
              throw new HttpError(404, "This game's source isn't available");
            }),
          );
      if (sourceProblem(files)) throw new HttpError(422, 'This game is too large to remix');
      return create(actor, files, game.manifest.name, {
        slug: game.slug,
        name: game.manifest.name,
        // Makers' names are looked up when read, so they are never copied.
        author: v ? '' : game.author,
      });
    });

    route('GET /api/maker/types', async ({ req }) => {
      const plain = join(config.distDir, 'types.json');
      const zipped = /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')
        ? await fileBody(`${plain}.gz`)
        : null;
      const file = zipped ?? (await fileBody(plain, false));
      if (!file) throw new HttpError(404, 'Not found');
      return new Reply(file, {
        'content-type': 'application/json',
        'cache-control': 'private, max-age=3600',
        'x-content-type-options': 'nosniff',
        vary: 'accept-encoding',
        ...(zipped ? { 'content-encoding': 'gzip' } : {}),
      });
    });
  },
});
