// Games played from a home screen widget. The server runs the rules and draws
// the board, and the device keeps the game as a sealed token.

import type { IncomingMessage } from 'node:http';
import {
  WIDGET_CONTRACT as C,
  can,
  formerSlugs,
  type GameSummary,
  GUEST,
  inApp,
  isWidgetEntry,
  isWidgetStageCell,
  WIDGET_LEVEL_HEADER,
  WIDGET_STAGE,
  WIDGET_STAGE_LEVEL,
  type WidgetCatalog,
  type WidgetListing,
  type WidgetPicture,
  type WidgetState,
  widgetLevel,
} from 'zolvery/platform';
import {
  botWait,
  deriveSeed,
  ExecError,
  fitsWidget,
  hasWidget,
  LIMITS,
  type MiniGame,
  newSeed,
  platformDay,
  playMini,
  RULES_FAILED,
  type Rules,
  RulesError,
  sandboxRules,
  startMini,
  startWidget,
  tapWidget,
  type WidgetFrame,
  type WidgetGame,
  type WidgetSetup,
} from 'zolvery/runtime';
import { defineFeature } from '../core/app';
import { BUDGET } from '../core/config';
import { type Ctx, HttpError } from '../core/http';
import { cache } from '../core/shared';
import { MATCHES } from '../matches/service';
import { BOARD_ART } from '../previews';
import { PUBLISHING } from '../publish/service';
import { admission, busy } from './admit';
import { boardCache, remembering, rememberingMini } from './boards';
import { isSealed, ownDigest, type Sealed } from './carry';
import { entries } from './entries';
import { gridPicture, type Screen } from './layout';
import { byKind, listings, sectioned } from './listing';
import { minis, onWatch, sizeOf, soloPainter, staged } from './mini';
import { vault } from './seal';

const offered = (g: GameSummary | null): g is GameSummary =>
  !!g && inApp(g) && can(GUEST, 'game.view', g) && fitsWidget(g.manifest);

/** A failure that may pass, such as a full queue or a worker that ran out of time. */
const passing = (e: unknown) =>
  e instanceof ExecError && (e.kind === 'busy' || e.kind === 'engine');
const failed = (e: unknown): e is Error =>
  (e instanceof RulesError || e instanceof ExecError) && !passing(e);

const levelOf = (req: IncomingMessage) => widgetLevel(req.headers[WIDGET_LEVEL_HEADER]);
const screenOf = (req: IncomingMessage, given: any): Screen => {
  const room = given?.room;
  const side = (n: unknown) =>
    Number.isInteger(n) && (n as number) > 0 && (n as number) <= WIDGET_STAGE.side;
  return {
    level: levelOf(req),
    surface:
      typeof given?.surface === 'string' && /^[a-z]{1,20}$/.test(given.surface)
        ? given.surface
        : null,
    picker: given?.picker === true,
    room: Array.isArray(room) && room.length === 2 && room.every(side) ? [room[0], room[1]] : null,
  };
};

export default defineFeature({
  name: 'widgets',
  after: ['matches', 'previews'],
  async setup(app) {
    const L = BUDGET.widgets;
    const matches = app.services.get(MATCHES);
    const draw = app.services.get(BOARD_ART);
    const listing = listings(draw.tile);
    const { gameListing, watchListing, shownGame } = listing;
    const all = minis(app, matches);
    const sealed = vault<Sealed>(await matches.key('widgets'), LIMITS.stateBytes * 2);
    const perClient = app.clientLimit(L.perClientMinute, 60_000);
    const admit = admission(app);
    // Only first-party games are renamed, and only by a deploy.
    const former = formerSlugs(await app.catalog.list());

    /** Each version's widget, or null for versions without one. */
    const setups = cache<string, WidgetSetup | null>(L.games);
    const boards = boardCache(L.boards);
    const owns = cache<string, string | null>(L.games);
    const loading = new Map<string, Promise<WidgetSetup | null>>();

    async function ownOf(version: string) {
      if (!owns.has(version)) {
        const program = await app.catalog.rules(version);
        owns.set(version, program && ownDigest(program));
      }
      return owns.get(version) ?? undefined;
    }

    async function load(g: GameSummary): Promise<WidgetSetup | null> {
      let found: WidgetSetup | null = null;
      // Looked at here first, so games without a widget stay out of the rules cache.
      const program = await app.catalog.rules(g.version);
      if (program && hasWidget(program)) {
        owns.set(g.version, ownDigest(program));
        const rules = await matches.rules(g.version);
        try {
          const seed = await deriveSeed('widgets', g.slug);
          found = (await startWidget(rules, g.manifest, { seed, day: platformDay() })).setup;
        } catch (e) {
          if (passing(e)) throw e;
          console.error(`The widget of ${g.slug} failed: ${(e as Error).message}`);
        }
      }
      setups.set(g.version, found);
      return found;
    }

    /** Loads each version once, however many ask right after a deploy. */
    async function setupOf(g: GameSummary): Promise<WidgetSetup | null> {
      if (setups.has(g.version)) return setups.get(g.version)!;
      let job = loading.get(g.version);
      if (!job) {
        job = load(g).finally(() => loading.delete(g.version));
        loading.set(g.version, job);
      }
      return job;
    }

    // One search of each kind at a time, since the first reads every game's rules.
    const finding = new Map<string, Promise<WidgetCatalog>>();
    async function find(screen: Screen): Promise<WidgetCatalog> {
      const watch = onWatch(screen);
      const more = screen.level >= WIDGET_STAGE_LEVEL && (watch || !!screen.mini);
      const found: { g: GameSummary; place: number; order: number }[] = [];
      for (const g of await app.catalog.list()) {
        if (!offered(g)) continue;
        let s: { order?: number } | null = null;
        // Watches keep an order of their own ahead of the usual one.
        let place: number | undefined;
        if (more) {
          // A grid widget's listing carries the same order, so listing starts no game.
          const l = await all.listing(g.version, g.manifest);
          if (staged(l, screen) || (l && !watch)) s = l;
          else continue;
          if (watch) place = l?.watchOrder;
        } else s = await setupOf(g);
        if (s)
          found.push({
            g,
            place: place ?? Number.MAX_SAFE_INTEGER,
            order: s.order ?? Number.MAX_SAFE_INTEGER,
          });
      }
      found.sort(
        (a, b) =>
          a.place - b.place ||
          a.order - b.order ||
          a.g.manifest.name.localeCompare(b.g.manifest.name),
      );
      const most = more ? C.listedMore : C.listed;
      const items = await Promise.all(
        found.slice(0, most).map(async ({ g }) => ({
          g,
          item: await (watch ? watchListing(g) : gameListing(g)),
        })),
      );
      const games = items.length > C.listed ? byKind(items) : items.map((i) => i.item);
      return {
        v: 1,
        ...(watch ? { surface: 'watch' as const } : {}),
        games: sectioned([], games, most),
      };
    }

    const drawn = cache<string, string>(L.pieces);
    const pieces = (f: WidgetFrame, s: WidgetSetup, version: string) =>
      f.sides.map((p) => {
        const k = `${version}:${JSON.stringify(p)}`;
        let png = drawn.get(k);
        if (!png) {
          png = draw.piece(p, s.art, L.pieceSide).toString('base64');
          drawn.set(k, png);
        }
        return png;
      });

    const picture = (f: WidgetFrame, s: WidgetSetup): WidgetPicture => gridPicture(draw, f, s.art);

    const wait = () => botWait({ speed: () => 'brisk' });

    /** What every way of playing a game against computers shares. */
    async function carrying(g: GameSummary, was: Sealed | null) {
      const digest = await matches.digest(g.version);
      const own = await ownOf(g.version);
      return carrier(g.slug, digest, own, await shownGame(g), was);
    }
    function carrier(
      slug: string,
      digest: string,
      own: string | undefined,
      game: WidgetListing,
      was: Sealed | null,
    ) {
      const seal = (game: WidgetGame & Pick<Sealed, 'chosen'>) => {
        const token = sealed.seal({ ...game, slug, rules: digest, own });
        if (token.length > L.tokenChars)
          throw new HttpError(422, 'This game is too long for a widget. Open it in Zolvery.');
        return token;
      };
      const head = { v: 1 as const, game };
      const same = was?.rules === digest;
      const goes = !!was && (same || (!!own && was.own === own));
      /** A game carried over a change in the kit starts over if it no longer plays. */
      const over = (e: unknown) => {
        if (same || !failed(e)) throw e;
        return null;
      };
      return { seal, head, goes, over };
    }

    async function playStaged(
      g: Pick<GameSummary, 'version' | 'manifest'>,
      loaded: Rules,
      { seal, head, goes, over }: ReturnType<typeof carrier>,
      was: Sealed | null,
      cell: number | null,
      stale: boolean,
      screen: Screen,
      icon?: string,
    ): Promise<WidgetState> {
      const rules = rememberingMini(loaded, g.version, boards);
      const size = sizeOf(screen);
      const watch = onWatch(screen);
      const paint = soloPainter(
        draw,
        { name: g.manifest.name, version: icon, path: head.game.path },
        screen,
      );
      const token = (game: MiniGame) => {
        const of = (held: MiniGame['held']) =>
          seal({
            match: game.match,
            held: null,
            ...(Object.keys(held).length ? { chosen: held } : {}),
          });
        const { past, ...rest } = game.held;
        if (!past) return of(rest);
        try {
          return of(game.held);
        } catch {
          // A long game goes on without what Undo remembers.
          return of(rest);
        }
      };
      const tap = isWidgetStageCell(cell) ? cell : null;
      const played =
        was && goes
          ? await playMini(
              rules,
              g.manifest,
              { match: was.match, held: was.chosen ?? {} },
              tap,
              size.room,
            ).catch(over)
          : null;
      if (played) {
        const s = await all.setup(g.version, g.manifest, rules);
        const out: WidgetState = {
          ...head,
          ...(await paint(played.frame, s)),
          token: token(played.game),
        };
        if (played.before) {
          out.before = await paint(played.before, s);
          out.wait = wait();
        }
        const feel = played.feel ?? (cell !== null && tap === null ? 'none' : undefined);
        if (watch && feel) out.feel = feel;
        return out;
      }
      const r = await startMini(rules, g.manifest, {
        seed: newSeed(),
        day: platformDay(),
        room: size.room,
        setup: all.kept(g.version),
      });
      all.keep(g.version, r.setup);
      const frame = was || stale ? { ...r.frame, said: 'Started a new game' } : r.frame;
      return { ...head, ...(await paint(frame, r.setup)), token: token(r.game) };
    }

    async function play(g: GameSummary, was: Sealed | null, cell: number | null, stale: boolean) {
      const rules = remembering(await matches.rules(g.version), g.version, boards);
      const { seal, head, goes, over } = await carrying(g, was);
      const kept = goes ? await setupOf(g) : null;
      const played = was && kept ? await tapWidget(rules, g.manifest, was, cell).catch(over) : null;
      if (played && kept) {
        const s = kept;
        const r = played;
        const out: WidgetState = {
          ...head,
          ...picture(r.frame, s),
          pieces: pieces(r.frame, s, g.version),
          token: seal(r.game),
        };
        if (r.before) {
          out.before = picture(r.before, s);
          out.wait = wait();
        }
        return out;
      }
      const r = await startWidget(rules, g.manifest, { seed: newSeed(), day: platformDay() });
      setups.set(g.version, r.setup);
      const out: WidgetState = {
        ...head,
        ...picture(r.frame, r.setup),
        pieces: pieces(r.frame, r.setup, g.version),
        token: seal(r.game),
      };
      if (was || stale) out.status = out.note = 'Started a new game';
      return out;
    }

    const tapOf = (given: any): { token?: string | null; cell?: number | null } => {
      const { token, cell } = given && typeof given === 'object' ? given : {};
      if (token != null && (typeof token !== 'string' || token.length > L.tokenChars))
        throw new HttpError(400, 'Invalid token');
      if (cell != null && !Number.isInteger(cell)) throw new HttpError(400, 'Invalid cell');
      return { token, cell };
    };

    const filled = await entries(app, { draw, admit, listing, boards, minis: all });
    /** Game slugs read only a browser's session, so a widget key alone unlocks nothing. */
    const screenFor = (ctx: Ctx, given: unknown): Screen => {
      const s = screenOf(ctx.req, given);
      return s.level >= WIDGET_STAGE_LEVEL ? { ...s, mini: all.on(ctx.actor) } : s;
    };

    app.route('GET /api/widgets', async (ctx) => {
      const h = levelOf(ctx.req) >= 2 ? await filled.holderOf(ctx) : null;
      if (!h) perClient(ctx.req);
      const screen = screenFor(ctx, { surface: ctx.url.searchParams.get('surface') });
      const kind = `${onWatch(screen)}:${!!screen.mini}`;
      let job = finding.get(kind);
      if (!job) {
        job = find(screen).finally(() => finding.delete(kind));
        finding.set(kind, job);
      }
      const list = await job.catch((e) => {
        throw passing(e) ? busy() : e;
      });
      if (!h) return list;
      const most = screen.mini || onWatch(screen) ? C.listedMore : C.listed;
      const out: WidgetCatalog = {
        ...list,
        games: sectioned(await filled.list(h, screen), list.games, most),
      };
      return out;
    });

    app.route(
      'POST /api/widgets/:slug',
      async (ctx) => {
        const { req, params, body } = ctx;
        if (isWidgetEntry(params.slug) && levelOf(req) >= 2) {
          const h = await filled.holderOf(ctx);
          if (!h) perClient(req);
          const given = await body().catch((e) => {
            if (e instanceof HttpError && e.status < 500) return {};
            throw e;
          });
          return filled.answer(ctx, h, given, screenOf(req, given));
        }
        perClient(req);
        const given = await body();
        const { token, cell } = tapOf(given);
        const g = await app.catalog.get(former.get(params.slug) ?? params.slug);
        if (!offered(g)) throw new HttpError(404, 'This game has no widget');
        const opened = token ? sealed.open(token) : null;
        const mine = isSealed(opened) && (former.get(opened.slug) ?? opened.slug) === g.slug;
        const was = mine ? opened : null;
        const screen = screenFor(ctx, given);
        const later = (e: unknown) => {
          throw passing(e) ? busy() : e;
        };
        const free =
          (screen.mini || onWatch(screen)) &&
          staged(await all.listing(g.version, g.manifest).catch(later), screen);
        if (!free && (onWatch(screen) || !(await setupOf(g).catch(later))))
          throw new HttpError(404, 'This game has no widget');
        try {
          const out = await admit(req, was?.match.seed ?? null, async () =>
            free
              ? playStaged(
                  g,
                  await matches.rules(g.version),
                  await carrying(g, was),
                  was,
                  cell ?? null,
                  !!token && !was,
                  screen,
                  g.version,
                )
              : play(g, was, cell ?? null, !!token && !was),
          );
          // Phones keep the game under the name they asked for.
          out.game.slug = params.slug;
          return out;
        } catch (e) {
          if (e instanceof HttpError) throw e;
          if (passing(e)) throw busy();
          if (e instanceof RulesError || e instanceof ExecError) {
            console.error(`Widget failed for ${g.slug}: ${JSON.stringify(e.message)}`);
            throw new HttpError(422, RULES_FAILED);
          }
          throw e;
        }
      },
      { bodyBytes: L.tokenChars + 1024 },
    );

    // A maker tries the mini view of a draft in the editor. Nobody else is offered it.
    app.route(
      'POST /api/maker/games/:id/mini/:preview',
      async ({ req, params, body, actor }): Promise<WidgetState> => {
        perClient(req);
        const publishing = app.services.find(PUBLISHING);
        const draft = await publishing?.game(params.id);
        const kept =
          draft && can(actor, 'draft.edit', { ownerId: draft.ownerId })
            ? await publishing!.previewRules(draft.id, params.preview)
            : null;
        if (!draft || !kept) throw new HttpError(404, 'This preview has expired');
        const given = await body();
        const { token, cell } = tapOf(given);
        const version = `preview-${params.preview}`;
        const opened = token ? sealed.open(token) : null;
        const was = isSealed(opened) && opened.slug === version ? opened : null;
        const screen = { ...screenOf(req, given), level: WIDGET_STAGE_LEVEL, mini: true };
        const game = { slug: version, name: kept.manifest.name, icon: null, path: '' };
        try {
          return await admit(req, was?.match.seed ?? null, () =>
            playStaged(
              { version, manifest: kept.manifest },
              sandboxRules(app.rules.behind(), kept.rules),
              carrier(version, version, undefined, game, was),
              was,
              cell ?? null,
              !!token && !was,
              screen,
            ),
          );
        } catch (e) {
          if (passing(e)) throw busy();
          // The maker wrote these rules and may read why they failed.
          if (e instanceof RulesError || e instanceof ExecError)
            throw new HttpError(422, e.message.slice(0, 300));
          throw e;
        }
      },
      { allow: 'draft.create', bodyBytes: L.tokenChars + 1024 },
    );
  },
});
