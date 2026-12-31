// Digital Asset Links, which let the Android app open this site without a browser bar.
import { ANDROID_PACKAGE } from 'zolvery/platform';
import { defineFeature } from '../core/app';
import { Reply } from '../core/http';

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

export default defineFeature({
  name: 'mobile',
  setup(app) {
    const certs = fingerprints(app.config.env.ANDROID_CERT_SHA256);
    const ids = packages(app.config.env.ANDROID_PACKAGE);
    if (!certs.length) return;
    const body = JSON.stringify(
      ids.map((id) => ({
        relation: ['delegate_permission/common.handle_all_urls'],
        target: { namespace: 'android_app', package_name: id, sha256_cert_fingerprints: certs },
      })),
    );
    const reply = new Reply(body, {
      'content-type': 'application/json',
      'cache-control': 'public, max-age=3600',
      'x-content-type-options': 'nosniff',
    });
    app.route('GET /.well-known/assetlinks.json', () => reply);
  },
});
