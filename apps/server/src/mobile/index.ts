// Digital Asset Links, which let the Android app open this site without a browser bar.
import { defineFeature } from '../core/app';
import { Reply } from '../core/http';

export const ANDROID_PACKAGE = 'com.aprovan.zolvery';

/** Reads comma-separated SHA-256 certificate fingerprints. */
export function fingerprints(raw = ''): string[] {
  const list = raw
    .split(/[,\s]+/)
    .filter(Boolean)
    .map((f) => f.toUpperCase());
  for (const f of list)
    if (!/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(f))
      throw new Error(`ANDROID_CERT_SHA256 has a malformed fingerprint: ${f}`);
  return [...new Set(list)];
}

export default defineFeature({
  name: 'mobile',
  setup(app) {
    const certs = fingerprints(app.config.env.ANDROID_CERT_SHA256);
    if (!certs.length) return;
    const body = JSON.stringify([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: ANDROID_PACKAGE,
          sha256_cert_fingerprints: certs,
        },
      },
    ]);
    const reply = new Reply(body, {
      'content-type': 'application/json',
      'cache-control': 'public, max-age=3600',
      'x-content-type-options': 'nosniff',
    });
    app.route('GET /.well-known/assetlinks.json', () => reply);
  },
});
