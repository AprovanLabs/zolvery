import { globSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { GROUPS_PATH } from 'zolvery/browse';
import {
  ALERT_SHELL,
  APP_LINKS,
  APP_PAGES,
  BILLING_TERMS_PATH,
  BUILD_MARK,
  CLIENT_HEADER,
  clientText,
  FCM,
  INTERNAL_AGENT,
  INTERNAL_CHANNEL,
  PLANS_PATH,
  PUSH_LINK,
  SHELL_PARAM,
  WIDGET_CONTRACT,
  WIDGET_PAIRING,
} from 'zolvery/platform';

const manifest = readFileSync('apps/android/app/src/main/AndroidManifest.xml', 'utf8').replace(
  /<!--[\s\S]*?-->/g,
  '',
);
const attrs = (tag: string) =>
  Object.fromEntries([...tag.matchAll(/android:(\w+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));

/** The paths an intent filter claims, written as `APP_LINKS` writes them. */
function claimed(filter: string) {
  const data = [...filter.matchAll(/<data\s[^>]*>/g)].map(([tag]) => attrs(tag));
  const paths = data.flatMap(({ path, pathPrefix, ...rest }) => {
    for (const k of Object.keys(rest)) expect(['scheme', 'host'], k).toContain(k);
    return [...(path ? [path] : []), ...(pathPrefix ? [`${pathPrefix}*`] : [])];
  });
  return {
    schemes: data.flatMap((d) => d.scheme ?? []),
    hosts: data.flatMap((d) => d.host ?? []),
    // A filter without paths claims the whole host.
    paths: paths.length ? paths : ['/*'],
  };
}

const filters = [...manifest.matchAll(/<intent-filter\b[^>]*>[\s\S]*?<\/intent-filter>/g)]
  .map(([f]) => f)
  .filter((f) => f.includes('android.intent.category.BROWSABLE'));

const java = (name: string) =>
  readFileSync(`apps/android/app/src/main/java/app/aprovan/zolvery/${name}.java`, 'utf8');

it('opens the same links in the Android app as in every phone app', () => {
  expect(filters).toHaveLength(3);
  const [filter] = filters;
  expect(filter).toContain('android:autoVerify="true"');
  expect(filter).toContain('android.intent.action.VIEW');
  expect(filter).toContain('android.intent.category.DEFAULT');
  const { schemes, hosts, paths } = claimed(filter);
  expect(schemes).toEqual(['https']);
  expect(hosts).toEqual(['@string/hostName']);
  const claims = (p: string) =>
    paths.some((c) => (c.endsWith('*') ? p.startsWith(c.slice(0, -1)) : p === c));
  // Chrome delegates notifications only for claimed addresses, so every page is claimed.
  const routed = globSync('apps/web/src/**/*.tsx').flatMap((f) =>
    [...readFileSync(f, 'utf8').matchAll(/\bpath: '(\/[^']*)'/g)].map((m) => m[1]!),
  );
  expect(routed).toContain('/account');
  for (const p of [
    ...APP_LINKS,
    ...Object.values(APP_PAGES),
    BILLING_TERMS_PATH,
    PLANS_PATH,
    GROUPS_PATH,
    WIDGET_CONTRACT.pickPath,
    WIDGET_PAIRING.page,
    ...routed,
  ])
    expect(claims(p), p).toBe(true);
  // Chrome requests a link before handing it to the app, which would spend a sign-in.
  expect(claims('/api/auth/callback')).toBe(false);
  const links = /LINKS = Pattern\.compile\("\/\((.+)\)\(\[/.exec(java('AppLinks'))![1]!;
  expect(
    links
      .split('|')
      .map((l) => `/${l.replace('.+', '*')}`)
      .sort(),
  ).toEqual([...APP_LINKS].sort());
  expect(java('AppLinks')).toContain(`ALERT = "${ALERT_SHELL}"`);
  expect(java('AppLinks')).toContain(`getQueryParameter("${SHELL_PARAM}")`);
});

it('returns widget pairings to the Android app', () => {
  const { schemes, hosts } = claimed(filters[1]!);
  expect(schemes.map((s, i) => `${s}://${hosts[i]}`)).toEqual([WIDGET_PAIRING.callback]);
  const key = java('WidgetKey');
  for (const s of [WIDGET_PAIRING.page, WIDGET_PAIRING.claimPath, WIDGET_PAIRING.mark])
    expect(key).toContain(`"${s}"`);
  expect(key).toContain(`SCHEME = "${schemes[0]}", HOST = "${hosts[0]}"`);
});

it('hands approvals for notifications to the Android app', () => {
  const { schemes, hosts } = claimed(filters[2]!);
  expect(schemes.map((s, i) => `${s}://${hosts[i]}`)).toEqual([PUSH_LINK.callback]);
  const push = java('Push');
  expect(push).toContain(`CLAIM = "${PUSH_LINK.claimPath}"`);
  expect(push).toContain(`MARK = "${PUSH_LINK.mark}", HOST = "${hosts[0]}"`);
  expect(push).toContain(`"${FCM}"`);
});

it('marks only internal builds of the apps with their channel', () => {
  const read = (f: string) => readFileSync(f, 'utf8');
  expect(java('AppLinks')).toContain(
    `BUILD_MARK = "${BUILD_MARK}", INTERNAL = "${INTERNAL_CHANNEL}"`,
  );
  const client = clientText({ platform: 'android', channel: INTERNAL_CHANNEL });
  expect(java('WidgetApi')).toContain(
    `CLIENT_HEADER = "${CLIENT_HEADER}", INTERNAL_CLIENT = "${client}"`,
  );
  const gradle = read('apps/android/app/build.gradle');
  expect(gradle.match(/"internalChannel", "true"/g)).toHaveLength(1);
  expect(gradle).toMatch(/internal \{[^}]*"internalChannel", "true"/);
  expect(
    globSync('apps/android/app/src/**/*.xml').filter((f) => read(f).includes('internalChannel')),
  ).toEqual([]);
  expect(read('.github/workflows/android.yml')).toContain("inputs.build_type || 'both'");

  expect(read('apps/ios/Shared/Site.swift')).toContain(`" ${INTERNAL_AGENT}"`);
  // Only the archive for an internal upload gets the key.
  const named = globSync([
    'apps/ios/**/*.{plist,yml,sh,entitlements,xcconfig}',
    '.github/workflows/*',
  ]).filter((f) => read(f).includes('ZolveryChannel'));
  expect(named).toEqual(['apps/ios/scripts/archive.sh']);
  expect(read('apps/ios/scripts/release.sh')).toContain(
    '<key>testFlightInternalTestingOnly</key><$internal/>',
  );
});
