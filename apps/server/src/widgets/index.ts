// Games played from a home screen widget. The server runs the rules and draws

// the board, and the device keeps the game as a sealed token.
import {
  can,
  type GameSummary,
  GUEST,
  inApp,
  pngIcon,
  type WidgetCatalog,
  type WidgetListing,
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
import { BUDGET } from '../core/config';
import { HttpError } from '../core/http';
import { limiter, slots, tooMany } from '../core/limit';
import { cache } from '../core/shared';
import { MATCHES } from '../matches/service';
import { BOARD_ART } from '../previews';
import { vault } from './seal';

interface Sealed extends WidgetGame {
  slug: string;
  /** The digest of the rules this game runs on. */
  rules: string;
}

const listing = (g: GameSummary): WidgetListing => ({
  slug: g.slug,
  name: g.manifest.name,
  icon: pngIcon(g),
  path: `/play/${encodeURIComponent(g.slug)}`,
});

const offered = (g: GameSummary | null): g is GameSummary =>
  !!g && inApp(g) && can(GUEST, 'game.view', g) && fitsWidget(g.manifest);

const busy = () => new HttpError(503, 'Zolvery is busy right now. Try again in a moment.');

export default defineFeature({
  name: 'widgets',
  after: ['matches', 'previews'],
  async setup(app) {
    const L = BUDGET.widgets;
    const matches = app.services.get(MATCHES);
    const draw = app.services.get(BOARD_ART);
    const sealed = vault<Sealed>(await matches.key('widgets'), LIMITS.stateBytes * 2);
    const perClient = app.clientLimit(L.perClientMinute, 60_000);
    const held = app.clientGauge(L.perClient);
    const overall = app.config.dev ? () => {} : limiter(L.perMinute, 60_000);
    const turn = slots(L.running, L.waiting, busy);

    /** Each version's widget, or null for versions without one. */
    const setups = cache<string, WidgetSetup | null>(L.games);
    const boards = cache<string, WidgetShown>(L.boards);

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

    async function setupOf(g: GameSummary): Promise<WidgetSetup | null> {
      if (setups.has(g.version)) return setups.get(g.version)!;
      let found: WidgetSetup | null = null;
      // Looked at here first, so games without a widget stay out of the rules cache.
      const program = await app.catalog.rules(g.version);
      if (program && hasWidget(program)) {
        const rules = await matches.rules(g.version);
        try {
          const seed = await deriveSeed('widgets', g.slug);
          found = (await startWidget(rules, g.manifest, { seed, day: platformDay() })).setup;
        } catch (e) {
          if (e instanceof ExecError && (e.kind === 'busy' || e.kind === 'engine')) throw e;
          console.error(`The widget of ${g.slug} failed: ${(e as Error).message}`);
        }
      }
      setups.set(g.version, found);
      return found;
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
      return { v: 1, games: found.map(({ g }) => listing(g)) };
    }

    const picture = (f: WidgetFrame, s: WidgetSetup): WidgetPicture => ({
      image: draw(f, s.art, L.side).toString('base64'),
      rows: f.board.rows,
      cols: f.board.cols,
      taps: f.taps,
      holding: f.held !== null,
      labels: f.board.cells.map(
        (c, i) =>
          c?.label ?? `Row ${Math.floor(i / f.board.cols) + 1}, column ${(i % f.board.cols) + 1}`,
      ),
      status: f.status,
      over: f.over,
      won: f.won,
    });

    async function play(g: GameSummary, was: Sealed | null, cell: number | null, stale: boolean) {
      const rules = remembering(await matches.rules(g.version), g.version);
      const digest = await matches.digest(g.version);
      const seal = (game: WidgetGame) => {
        const token = sealed.seal({ ...game, slug: g.slug, rules: digest });
        if (token.length > L.tokenChars)
          throw new HttpError(422, 'This game is too long for a widget. Open it in Zolvery.');
        return token;
      };
      const head = { v: 1 as const, game: listing(g) };
      if (was && was.rules === digest) {
        const s = (await setupOf(g))!;
        const r = await tapWidget(rules, g.manifest, was, cell);
        const out: WidgetState = { ...head, ...picture(r.frame, s), token: seal(r.game) };
        if (r.before) {
          out.before = picture(r.before, s);
          out.wait = botWait({ speed: () => 'brisk' });
        }
        return out;
      }
      const r = await startWidget(rules, g.manifest, { seed: newSeed(), day: platformDay() });
      setups.set(g.version, r.setup);
      const out: WidgetState = { ...head, ...picture(r.frame, r.setup), token: seal(r.game) };
      if (was || stale) out.status = 'Started a new game';
      return out;
    }

    app.route('GET /api/widgets', async ({ req }) => {
      perClient(req);
      finding ??= find().finally(() => {
        finding = null;
      });
      return finding;
    });

    app.route(
      'POST /api/widgets/:slug',
      async ({ req, params, body }) => {
        perClient(req);
        const given = await body();
        const { token, cell } = given && typeof given === 'object' ? given : {};
        if (token != null && (typeof token !== 'string' || token.length > L.tokenChars))
          throw new HttpError(400, 'Invalid token');
        if (cell != null && !Number.isInteger(cell)) throw new HttpError(400, 'Invalid cell');
        const g = await app.catalog.get(params.slug);
        if (!offered(g)) throw new HttpError(404, 'This game has no widget');
        const opened = token ? sealed.open(token) : null;
        const was = opened?.slug === g.slug ? opened : null;
        if (!(await setupOf(g))) throw new HttpError(404, 'This game has no widget');
        const release = held(req);
        if (!release) throw tooMany();
        try {
          overall('all');
          return await turn(() => play(g, was, cell ?? null, !!token && !was));
        } catch (e) {
          if (e instanceof HttpError || (e instanceof ExecError && e.kind === 'busy')) throw e;
          if (e instanceof RulesError || e instanceof ExecError) {
            console.error(`Widget failed for ${g.slug}: ${JSON.stringify(e.message)}`);
            throw new HttpError(422, RULES_FAILED);
          }
          throw e;
        } finally {
          release();
        }
      },
      { bodyBytes: L.tokenChars + 1024 },
    );
  },
});
