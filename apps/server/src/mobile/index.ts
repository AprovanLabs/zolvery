// What the phone apps need from the server: proof that they may open this
// site's links, and their catalog.
import { type Actor, ANDROID_PACKAGE, APP_LINKS, can, IOS_BUNDLE } from 'zolvery/platform';
import { type App, defineFeature } from '../core/app';
import { BUDGET } from '../core/config';
import { Reply } from '../core/http';
import { appleTeam } from '../core/jwt';
import { FAVORITES } from '../favorites/service';
import { MATCHES } from '../matches/service';
import { USAGE } from '../usage/service';
import { WIDGET_KEYS } from '../widgetkeys/service';
import { appBrowser } from './browse';
import { appCatalog, chatGames, offered, type Personal, RECENT } from './catalog';

const list = (raw: string) => raw.split(/[,\s]+/).filter(Boolean);

/** Reads comma-separated SHA-256 certificate fingerprints, with or without colons. */
export function fingerprints(raw = ''): string[] {
  const certs = list(raw.toUpperCase()).map((f) =>
    /^[0-9A-F]{64}$/.test(f) ? f.replace(/(..)(?=.)/g, '$1:') : f,
  );
  for (const f of certs)
    if (!/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(f))
      throw new Error(`ANDROID_CERT_SHA256 has a malformed fingerprint: ${f}`);
  return [...new Set(certs)];
}

/** Reads comma-separated Android application ids. Empty means the app in `apps/android`. */
export function packages(raw = ''): string[] {
  const ids = list(raw);
  for (const id of ids)
    if (!/^[A-Za-z]\w*(\.[A-Za-z]\w*)+$/.test(id))
      throw new Error(`ANDROID_PACKAGE has a malformed application id: ${id}`);
  return ids.length ? [...new Set(ids)] : [ANDROID_PACKAGE];
}

const published = (body: unknown) =>
  new Reply(JSON.stringify(body), {
    'content-type': 'application/json',
    'cache-control': 'public, max-age=3600',
    'x-content-type-options': 'nosniff',
  });

const favoritesOf = async (app: App, actor: Actor) =>
  (await app.services.find(FAVORITES)?.of(actor)) ?? [];
const hasAccount = (actor: Actor) =>
  actor.id !== null && can(actor, 'account.edit', { ownerId: actor.id });

/** What the asking player's own favorites and matches add to a chat's list. */
async function personal(app: App, actor: Actor, games: string[]): Promise<Personal> {
  const usage = app.services.find(USAGE);
  const rank = usage && ((slugs: string[], prior: string[]) => usage.rank(slugs, prior));
  if (actor.id === null || !hasAccount(actor)) return { rank };
  const favorites = await favoritesOf(app, actor);
  const loved = new Set(favorites);
  const rest = games.filter((g) => !loved.has(g));
  const recent = (await app.services.find(MATCHES)?.recent(actor.id, rest, RECENT)) ?? [];
  return { rank, favorites, recent };
}

export default defineFeature({
  name: 'mobile',
  setup(app) {
    const browser = appBrowser();
    const pace = app.clientLimit(BUDGET.discovery.browsePerMinute, 60_000);
    app.route('GET /api/app/catalog', async ({ url, actor }) => {
      const games = await app.catalog.list();
      const q = url.searchParams;
      // The same for everyone, like the rest of the app's catalog.
      const offer = app.services.find(WIDGET_KEYS)?.offered() ? { widget: { keys: true } } : {};
      if (q.get('for') === 'chat')
        return { ...appCatalog(games, q, await personal(app, actor, chatGames(games))), ...offer };
      return { ...appCatalog(games, q), browse: browser.finder(offered(games)), ...offer };
    });
    app.route('GET /api/app/browse', async ({ url, actor, req }) => {
      pace(req);
      const games = offered(await app.catalog.list());
      const favorites = hasAccount(actor) ? await favoritesOf(app, actor) : null;
      return browser.ask(games, url.searchParams, favorites);
    });
    const team = appleTeam(app.config.env.APPLE_TEAM_ID);
    if (team) {
      const links = published({
        applinks: {
          details: [
            {
              appIDs: [`${team}.${IOS_BUNDLE}`],
              components: APP_LINKS.map((path) => ({ '/': path })),
            },
          ],
        },
      });
      app.route('GET /.well-known/apple-app-site-association', () => links);
    }
    const certs = fingerprints(app.config.env.ANDROID_CERT_SHA256);
    const ids = packages(app.config.env.ANDROID_PACKAGE);
    if (!certs.length) return;
    const reply = published(
      ids.map((id) => ({
        relation: ['delegate_permission/common.handle_all_urls'],
        target: { namespace: 'android_app', package_name: id, sha256_cert_fingerprints: certs },
      })),
    );
    app.route('GET /.well-known/assetlinks.json', () => reply);
  },
});
