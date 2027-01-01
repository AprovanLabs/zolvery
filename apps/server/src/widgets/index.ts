// Games played from a home screen widget. The server runs the rules and draws
// the board, and the device keeps the game as a sealed token.
import {
  can,
  formerSlugs,
  type GameSummary,
  GUEST,
  inApp,
  isWidgetEntry,
  WIDGET_LEVEL_HEADER,
  widgetLevel,
  type WidgetCatalog,
  type WidgetPicture,
  type WidgetState,
} from 'zolvery/platform';
import {
  botWait,
  deriveSeed,
  ExecError,
  fitsWidget,
  hasWidget,
  LIMITS,
  newSeed,
  platformDay,
  RULES_FAILED,
  type Rules,
  RulesError,
  startWidget,
  tapWidget,
  type WidgetFrame,
  type WidgetGame,
  type WidgetSetup,
  type WidgetShown,
} from 'zolvery/runtime';
import { defineFeature } from '../core/app';
import type { IncomingMessage } from 'node:http';
import { BUDGET } from '../core/config';
import { HttpError } from '../core/http';
import { cache } from '../core/shared';
import { MATCHES } from '../matches/service';
import { BOARD_ART } from '../previews';
import { admission, busy } from './admit';
import { isSealed, ownDigest, type Sealed } from './carry';
import { entries } from './entries';
import { gridPicture, type Screen } from './layout';
import { listings, sectioned } from './listing';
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
  const side = (n: unknown) => Number.isInteger(n) && (n as number) > 0 && (n as number) <= 10_000;
  return {
    level: Number(req.headers[WIDGET_LEVEL_HEADER]),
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
    const { gameListing, shownGame } = listing;
    const sealed = vault<Sealed>(await matches.key('widgets'), LIMITS.stateBytes * 2);
    const perClient = app.clientLimit(L.perClientMinute, 60_000);
    const admit = admission(app);
    // Only first-party games are renamed, and only by a deploy.
    const former = formerSlugs(await app.catalog.list());

    /** Each version's widget, or null for versions without one. */
    const setups = cache<string, WidgetSetup | null>(L.games);
    const boards = cache<string, WidgetShown>(L.boards);
    const owns = cache<string, string | null>(L.games);
    const loading = new Map<string, Promise<WidgetSetup | null>>();

    /** Rules that remember what the widget showed, so picking a piece runs nothing. */
    const remembering = (rules: Rules, version: string): Rules => ({
      ...rules,
      async widget(match, view, me, setup) {
        const k = `${version}:${match.seed}:${match.seq}`;
        const hit = !setup && boards.get(k);
        if (hit) return hit;
        const shown = await rules.widget!(match, view, me, setup);
        const { setup: _, ...kept } = shown;
        boards.set(k, kept);
        return shown;
      },
    });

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

    // One search at a time, since the first reads every game's rules.
    let finding: Promise<WidgetCatalog> | null = null;
    async function find(): Promise<WidgetCatalog> {
      const found: { g: GameSummary; order: number }[] = [];
      for (const g of await app.catalog.list()) {
        if (!offered(g)) continue;
        const s = await setupOf(g);
        if (s) found.push({ g, order: s.order ?? Number.MAX_SAFE_INTEGER });
      }
      found.sort((a, b) => a.order - b.order || a.g.manifest.name.localeCompare(b.g.manifest.name));
      return {
        v: 1,
        games: sectioned([], await Promise.all(found.map(({ g }) => gameListing(g)))),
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

    async function play(g: GameSummary, was: Sealed | null, cell: number | null, stale: boolean) {
      const rules = remembering(await matches.rules(g.version), g.version);
      const digest = await matches.digest(g.version);
      const own = await ownOf(g.version);
      const seal = (game: WidgetGame) => {
        const token = sealed.seal({ ...game, slug: g.slug, rules: digest, own });
        if (token.length > L.tokenChars)
          throw new HttpError(422, 'This game is too long for a widget. Open it in Zolvery.');
        return token;
      };
      const head = { v: 1 as const, game: await shownGame(g) };
      const same = was?.rules === digest;
      const kept = was && (same || (own && was.own === own)) ? await setupOf(g) : null;
      // A game carried over a change in the kit starts over if it no longer plays.
      const played =
        was && kept
          ? await tapWidget(rules, g.manifest, was, cell).catch((e) => {
              if (same || !failed(e)) throw e;
              return null;
            })
          : null;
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
          out.wait = botWait({ speed: () => 'brisk' });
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

    const mine = await entries(app, { draw, admit, listing });

    app.route('GET /api/widgets', async (ctx) => {
      const h = levelOf(ctx.req) >= 2 ? await mine.holderOf(ctx) : null;
      if (!h) perClient(ctx.req);
      finding ??= find().finally(() => {
        finding = null;
      });
      const all = await finding.catch((e) => {
        throw passing(e) ? busy() : e;
      });
      if (!h) return all;
      const out: WidgetCatalog = { v: 1, games: sectioned(await mine.list(h), all.games) };
      return out;
    });

    app.route(
      'POST /api/widgets/:slug',
      async (ctx) => {
        const { req, params, body } = ctx;
        if (isWidgetEntry(params.slug) && levelOf(req) >= 2) {
          const h = await mine.holderOf(ctx);
          if (!h) perClient(req);
          const given = await body().catch((e) => {
            if (e instanceof HttpError && e.status < 500) return {};
            throw e;
          });
          return mine.answer(ctx, h, given, screenOf(req, given));
        }
        perClient(req);
        const given = await body();
        const { token, cell } = given && typeof given === 'object' ? given : {};
        if (token != null && (typeof token !== 'string' || token.length > L.tokenChars))
          throw new HttpError(400, 'Invalid token');
        if (cell != null && !Number.isInteger(cell)) throw new HttpError(400, 'Invalid cell');
        const g = await app.catalog.get(former.get(params.slug) ?? params.slug);
        if (!offered(g)) throw new HttpError(404, 'This game has no widget');
        const opened = token ? sealed.open(token) : null;
        const mine = isSealed(opened) && (former.get(opened.slug) ?? opened.slug) === g.slug;
        const was = mine ? opened : null;
        const setup = await setupOf(g).catch((e) => {
          throw passing(e) ? busy() : e;
        });
        if (!setup) throw new HttpError(404, 'This game has no widget');
        try {
          const out = await admit(req, was?.match.seed ?? null, () =>
            play(g, was, cell ?? null, !!token && !was),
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
  },
});
