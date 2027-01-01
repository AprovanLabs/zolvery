// What the phone apps need from the server: proof that they may open this
// site's links, and their catalog.
import { ANDROID_PACKAGE, APP_LINKS, IOS_BUNDLE } from 'zolvery/platform';
import { defineFeature } from '../core/app';
import { Reply } from '../core/http';
import { appCatalog } from './catalog';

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

/** Reads an Apple Developer team id. Empty means none. */
export function appleTeam(raw = ''): string | null {
  const id = raw.trim();
  if (id && !/^[A-Z0-9]{10}$/.test(id))
    throw new Error('APPLE_TEAM_ID is the ten-character team id from Apple');
  return id || null;
}

const published = (body: unknown) =>
  new Reply(JSON.stringify(body), {
    'content-type': 'application/json',
    'cache-control': 'public, max-age=3600',
    'x-content-type-options': 'nosniff',
  });

export default defineFeature({
  name: 'mobile',
  setup(app) {
    app.route('GET /api/app/catalog', async ({ url }) =>
      appCatalog(await app.catalog.list(), url.searchParams),
    );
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
