import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { APP_LINKS, WIDGET_PAIRING } from 'zolvery/platform';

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

it('opens the same links in the Android app as in every phone app', () => {
  expect(filters).toHaveLength(2);
  const [filter] = filters;
  expect(filter).toContain('android:autoVerify="true"');
  expect(filter).toContain('android.intent.action.VIEW');
  expect(filter).toContain('android.intent.category.DEFAULT');
  const { schemes, hosts, paths } = claimed(filter);
  expect(schemes).toEqual(['https']);
  expect(hosts).toEqual(['@string/hostName']);
  expect(paths.sort()).toEqual([...APP_LINKS].sort());
});

it('returns widget pairings to the Android app', () => {
  const { schemes, hosts } = claimed(filters[1]!);
  expect(schemes.map((s, i) => `${s}://${hosts[i]}`)).toEqual([WIDGET_PAIRING.callback]);
  const java = (name: string) =>
    readFileSync(`apps/android/app/src/main/java/app/aprovan/zolvery/${name}.java`, 'utf8');
  const key = java('WidgetKey');
  for (const s of [WIDGET_PAIRING.page, WIDGET_PAIRING.claimPath, WIDGET_PAIRING.mark])
    expect(key).toContain(`"${s}"`);
  expect(key).toContain(`SCHEME = "${schemes[0]}", HOST = "${hosts[0]}"`);
  const links = /LINKS = Pattern\.compile\("\/\((.+)\)\(\[/.exec(java('WidgetView'))![1]!;
  expect(
    links
      .split('|')
      .map((l) => `/${l.replace('.+', '*')}`)
      .sort(),
  ).toEqual([...APP_LINKS].sort());
});
