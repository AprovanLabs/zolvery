import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { testServer } from '../core/testing';
import mobile, { ANDROID_PACKAGE, fingerprints } from '.';

const PATH = '/.well-known/assetlinks.json';
const cert = (b: string) => Array(32).fill(b).join(':');

it('serves asset links for the configured certificates', async () => {
  const s = await testServer([mobile], {
    env: { ANDROID_CERT_SHA256: `${cert('ab')}, ${cert('CD')}` },
  });
  const res = await fetch(s.url + PATH);
  expect(res.headers.get('content-type')).toBe('application/json');
  expect(await res.json()).toEqual([
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: 'com.aprovan.zolvery',
        sha256_cert_fingerprints: [cert('AB'), cert('CD')],
      },
    },
  ]);
  await s.close();
});

it('serves nothing when unconfigured and refuses malformed values', async () => {
  const s = await testServer([mobile]);
  expect((await s.call(PATH)).status).toBe(404);
  await s.close();
  expect(() => fingerprints('AB:CD')).toThrow('ANDROID_CERT_SHA256');
});

it('matches the Android project', () => {
  const read = (f: string) =>
    JSON.parse(readFileSync(new URL(`../../../${f}`, import.meta.url), 'utf8'));
  const twa = read('android/twa-manifest.json');
  const web = read('web/pwa/public/manifest.webmanifest');
  expect(twa.packageId).toBe(ANDROID_PACKAGE);
  expect(twa.host).toBe('zolvery.com');
  // The Capacitor app ended at version code 8.
  expect(twa.appVersionCode).toBeGreaterThan(8);
  expect(read('android/app/src/main/res/raw/web_app_manifest.json')).toEqual(web);
});
