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
  guessName,
  type MadeLive,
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
import { type App, defineFeature, PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { type Ctx, fileBody, type Handler, HttpError, Reply } from '../core/http';
import { openBlobs, PREVIEW_DIR } from '../core/store';
import { MATCHES } from '../matches/service';
import { makerCatalog, openPreviews } from './catalog';
import { createCompiler, createGate } from './compiler';
import {
  type GameRow,
  MIGRATIONS,
  makerDb,
  newId,
  serialize,
  sha,
  toMakerGame,
  toVersion,
  type VersionRow,
} from './db';
import { PUBLISHING, type Published } from './service';

const MAX_GAMES = 50;
const MAX_VERSIONS = 100;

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
    // Kept apart from `app.blobs`, so removing unused ones can't touch other features' files.
    const blobs = openBlobs(join(config.dataDir, 'published'));
    const people = app.services.get(PLAYERS);
    const boards = app.services.get(BOARDS);
    const matches = app.services.get(MATCHES);
    const db = makerDb(store);
    const base = app.catalog;
    const compiler = createCompiler(join(config.distDir, 'kit.json'));
    // One set of checks at a time, so makers can't crowd out live matches.
    const checking = createGate({ queue: 4, waitMs: BUDGET.compile.checkMs });
    const previews = await openPreviews(
      join(config.dataDir, PREVIEW_DIR),
      BUDGET.compile.previews,
      BUDGET.compile.previewMs,
    );
    app.onClose(() => {
      previews.close();
      checking.close();
      compiler.close();
    });

    const extra: ExtraCheck[] = [];
    const listeners: ((p: Published) => void)[] = [];
    const retirers: ((slug: string) => void)[] = [];
    const testExecutor: Executor = {
      run: (p, a) => app.rules.run(p, a, { ticks: TEST_TICKS }),
    };

    // Source is read once a job's turn comes, so waiting jobs hold none.
    const stored = (id: string) => () => decode(JSON.parse(db.files(id)));
    const check = (owner: string, files: () => GameSource): Promise<Checked> =>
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
            }),
          )
          .catch(failed),
      );

    app.catalog = makerCatalog(base, db, blobs, previews, config.frameOrigin, (ids) =>
      people.names(ids),
    );

    const draftOf = (g: GameRow): Draft => ({
      ...toMakerGame(g),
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
        if (n >= MAX_GAMES) throw new HttpError(409, `You can keep at most ${MAX_GAMES} games`);
        store.run(
          `INSERT INTO maker_games (id, owner, name, parent, parent_slug, files, digest, created, updated)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          id,
          actor.id,
          name || guessName(files) || 'Untitled game',
          parent ? JSON.stringify(parent) : null,
          parent?.slug ?? null,
          json,
          sha(json),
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
    let blobsTurn: Promise<unknown> = Promise.resolve();
    const withBlobs = <T>(work: () => Promise<T>): Promise<T> => {
      const next = blobsTurn.then(work);
      blobsTurn = next.catch(() => {});
      return next;
    };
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
    app.onClose(() => blobsTurn.then(() => {}));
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
        matches.drop(slug);
        for (const r of retirers) r(slug);
      }
      store.run(
        `UPDATE maker_games SET parent_slug = NULL,
         parent = json_set(parent, '$.slug', '', '$.name', 'a removed game', '$.author', 'a former maker')
         WHERE parent_slug IN (SELECT slug FROM maker_games WHERE ${where} = ?)`,
        key,
      );
      store.run(
        `INSERT INTO maker_retired SELECT slug FROM maker_games WHERE ${where} = ? AND slug IS NOT NULL`,
        key,
      );
    };

    // The rows themselves go with the player through ON DELETE CASCADE.
    people.onDelete((id) => {
      retire('owner', id);
      return () => {
        previews.drop((c) => c.owner === id);
        void sweep();
      };
    });

    app.services.provide(PUBLISHING, {
      game(key) {
        const g = db.game(key) ?? db.bySlug(key);
        return g ? toMakerGame(g) : null;
      },
      games: (owner) => db.owned(owner).map(toMakerGame),
      draft(id) {
        const g = db.game(id);
        return g ? draftOf(g) : null;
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
    const maker = { allow: 'game.create' as const, token: true };
    const source = { ...maker, bodyBytes: BUDGET.compile.bodyBytes };
    const route = (spec: string, handler: Handler, options = maker) =>
      app.route(spec, handler, options);

    const owned = (ctx: Ctx, action: Action = 'game.edit') => {
      const g = db.game(ctx.params.id);
      // Other makers' drafts don't exist as far as the caller knows.
      if (!g || !can(ctx.actor, 'game.edit', { ownerId: g.owner }))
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
    route('GET /api/maker/games', ({ actor }) => db.owned(actor.id!).map(toMakerGame));
    route(
      'POST /api/maker/games',
      async (ctx) => {
        const { template, files, name } = await read<CreateGame>(ctx);
        const t = templateFor(String(template ?? 'blank'));
        if (!files && !t) throw new HttpError(400, 'Unknown template');
        return create(ctx.actor, files ?? t!.files, short(name, 60, 'The name'));
      },
      source,
    );
    route('GET /api/maker/games/:id', (ctx) => draftOf(owned(ctx)));
    route(
      'POST /api/maker/games/:id',
      async (ctx): Promise<Saved> => {
        owned(ctx);
        const { seq, files } = await read<SaveDraft>(ctx);
        const bad = sourceProblem(files);
        if (bad) throw new HttpError(400, bad);
        const json = serialize(files!);
        const digest = sha(json);
        return store.tx(() => {
          const g = owned(ctx);
          fresh(g, seq);
          const now = Date.now();
          store.run(
            `UPDATE maker_games SET files = ?, digest = ?, seq = seq + 1, updated = ?, name = ?
             WHERE id = ?`,
            json,
            digest,
            now,
            guessName(files!) ?? g.name,
            g.id,
          );
          return { seq: g.seq + 1, updatedAt: now, changed: g.live_digest !== digest };
        });
      },
      source,
    );
    route('POST /api/maker/games/:id/delete', (ctx) => {
      ctx.require('game.delete', { ownerId: owned(ctx).owner });
      const id = store.tx(() => {
        const g = owned(ctx);
        if (g.hidden) throw new HttpError(403, 'A hidden game can only be removed by a moderator');
        retire('id', g.id);
        store.run('DELETE FROM maker_games WHERE id = ?', g.id);
        return g.id;
      });
      previews.drop((c) => c.game === id);
      void sweep();
      return { ok: true };
    });

    route('POST /api/maker/games/:id/preview', async (ctx): Promise<PreviewResult> => {
      const g = owned(ctx);
      const built = await compiler
        .run(g.owner, (kit, compiled) => previewGame(stored(g.id)(), kit, app.rules, compiled))
        .catch((e) => ({ ok: false as const, problems: problemsOf(e) }));
      if ('ok' in built) return built;
      if (built.frame.html.length > BUDGET.compile.frameBytes)
        return { ok: false, problems: [{ message: 'The built game is too large' }] };
      // The game may have been deleted while it compiled.
      owned(ctx);
      previews.put(built.frame.hash, built.frame.html, built.frame.headers, {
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
    });

    route('POST /api/maker/games/:id/check', async (ctx): Promise<CheckReport> => {
      const g = owned(ctx);
      return (await check(g.owner, stored(g.id))).report;
    });

    const used = (s: string) => !!db.bySlug(s) || db.retired(s);
    const freeSlug = async (name: string) => {
      const want = slugify(name);
      const taken = async (s: string) => used(s) || !!(await base.get(s));
      if (!(await taken(want))) return want;
      for (;;) {
        const s = `${want}-${randomBytes(2).toString('hex')}`;
        if (!(await taken(s))) return s;
      }
    };

    route('POST /api/maker/games/:id/publish', async (ctx): Promise<PublishResult> => {
      owned(ctx, 'game.publish');
      const body = await read<PublishRequest>(ctx);
      const note = short(body.note, 200, 'The note');
      const g = owned(ctx, 'game.publish');
      // A first release has no results to clear.
      const reset = body.reset === true && !!g.live;
      fresh(g, body.seq);
      if (g.live_digest === g.digest && !reset)
        throw new HttpError(409, 'Nothing has changed since the live version');
      if (db.latest(g.id) >= MAX_VERSIONS)
        throw new HttpError(409, `A game can have at most ${MAX_VERSIONS} versions`);

      const { report, game } = await check(g.owner, stored(g.id));
      fresh(owned(ctx, 'game.publish'), g.seq);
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
            const now = owned(ctx, 'game.publish');
            // The checks took a while, and the maker may have lost the role since.
            const owner = people.get(now.owner);
            if (!owner || !can(owner, 'game.publish', { ownerId: now.owner }))
              throw new HttpError(403, 'You are not allowed to do that');
            fresh(now, body.seq);
            if (now.live_digest === now.digest && !reset)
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
            };
            const cols = Object.keys(row) as (keyof VersionRow)[];
            store.run(
              `INSERT INTO maker_versions (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`,
              ...cols.map((c) => row[c]),
            );
            store.run(
              'UPDATE maker_games SET slug = ?, name = ? WHERE id = ?',
              slug,
              game.manifest.name,
              g.id,
            );
            const restarted = goLive({ ...now, slug }, row, reset);
            return {
              ok: true,
              slug,
              version: toVersion(row, number),
              report,
              ...noted(restarted),
            };
          });
        } catch (e) {
          void sweep();
          throw e;
        }
      });
    });

    route('GET /api/maker/games/:id/versions', (ctx) => {
      const g = owned(ctx);
      const held = db.boards(g.id);
      return db.versions(g.id).map((v): VersionInfo => {
        const restarts = restartedBoards(held, (JSON.parse(v.manifest) as Manifest).boards);
        return { ...toVersion(v, g.live), ...(restarts.length ? { restarts } : {}) };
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
      return { ...toVersion(v, g.live), files: await sourceOf(v) };
    });
    route('POST /api/maker/games/:id/versions/:number/live', (ctx) =>
      store.tx((): MadeLive => {
        const g = owned(ctx, 'game.publish');
        const v = versionOf(ctx, g);
        const restarted = v.number !== g.live ? goLive(g, v, false) : [];
        return { ...toVersion(v, v.number), ...noted(restarted) };
      }),
    );

    // Remix

    const builtSource = (version: string) => join(config.distDir, 'games', version, 'source.json');
    const remixable = async (slug: string) => {
      const game = await app.catalog.get(slug);
      if (!game) throw new HttpError(404, 'That game was not found');
      return game;
    };
    app.route('GET /api/remix/:slug', async ({ params, require, actor }): Promise<RemixInfo> => {
      const game = await remixable(params.slug);
      require('game.view', game);
      const available =
        !!db.byVersion(game.version) || !!(await stat(builtSource(game.version)).catch(() => null));
      const mine = can(actor, 'game.edit', game) ? db.bySlug(game.slug)?.id : undefined;
      return { remixes: db.remixes(game.slug), available, ...(mine ? { mine } : {}) };
    });
    route('POST /api/remix/:slug', async ({ params, actor, require }) => {
      const game = await remixable(params.slug);
      require('game.remix', game);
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
