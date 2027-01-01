// Draws every icon of Zolvery from its logo and points the manifests at the new addresses.
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { APP_ICONS } from 'zolvery/platform';
import { rasterize } from '../apps/server/src/previews/build';
import { CROPPED, readLogo } from '../apps/server/src/previews/logo';

const WEB = 'apps/web/pwa/public';
const ANDROID = 'apps/android/app/src/main/res';
const IOS = [
  'apps/ios/App/Assets.xcassets/AppIcon.appiconset',
  'apps/ios/Messages/Assets.xcassets/iMessage App Icon.stickersiconset',
];
const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };

type Logo = ReturnType<typeof readLogo>;
interface Drawing {
  file: string;
  svg: string;
  opaque?: boolean;
}

const webFile = (path: string) => join(WEB, basename(path));

/** The mark as an Android vector, for the status bar. */
function vector({ mark }: Logo) {
  const paths = [...mark.matchAll(/<(path|circle) ([^>]*)\/>/g)].map(([, tag, attrs]) => {
    const a = Object.fromEntries([...attrs.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => m.slice(1)));
    if (tag === 'circle') {
      const [x, y, r] = [a.cx, a.cy, a.r].map(Number);
      return `    <path
        android:fillColor="#FFFFFF"
        android:pathData="M${x - r},${y}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0" />`;
    }
    return `    <path
        android:pathData="${a.d}"
        android:strokeColor="#FFFFFF"
        android:strokeWidth="${a['stroke-width']}"
        android:strokeLineCap="${a['stroke-linecap']}"
        android:strokeLineJoin="${a['stroke-linejoin']}" />`;
  });
  if (paths.length !== mark.split('<').length - 1)
    throw new Error("The Android icon takes only paths and circles in the logo's mark");
  return `<?xml version="1.0" encoding="utf-8"?>
<!-- Zolvery's logo in one color, for the status bar. Written by pnpm icons. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="100"
    android:viewportHeight="100">
${paths.join('\n')}
</vector>
`;
}

/** Everything drawn from the logo: pictures, and text files that name or hold it. */
export function icons(logo = readLogo()) {
  const now = (path: string) => path.replace(/-[0-9a-f]{8}\.png$/, `-${logo.digest}.png`);
  const web = (path: string, svg: string, opaque = false) => ({
    file: webFile(now(path)),
    svg,
    opaque,
  });
  const drawings: Drawing[] = [
    web(APP_ICONS.favicon, logo.tile(48)),
    web(APP_ICONS.touch, logo.field(180, 180), true),
    web(APP_ICONS.small, logo.tile(192)),
    web(APP_ICONS.large, logo.tile(512)),
    web(APP_ICONS.maskable, logo.field(512, 512, CROPPED), true),
    web(APP_ICONS.badge, logo.bare(96)),
  ];
  for (const [d, k] of Object.entries(DENSITIES)) {
    const masked = Math.floor(82 * k);
    drawings.push(
      { file: `${ANDROID}/drawable-${d}/splash.png`, svg: logo.tile(300 * k) },
      { file: `${ANDROID}/mipmap-${d}/ic_launcher.png`, svg: logo.tile(48 * k) },
      { file: `${ANDROID}/mipmap-${d}/ic_maskable.png`, svg: logo.field(masked, masked, CROPPED) },
    );
  }
  for (const dir of IOS)
    for (const f of readdirSync(dir).filter((f) => f.endsWith('.png'))) {
      const file = join(dir, f);
      const old = readFileSync(file);
      drawings.push({
        file,
        svg: logo.field(old.readUInt32BE(16), old.readUInt32BE(20)),
        opaque: true,
      });
    }

  const edit = (file: string, change: (s: string) => string) =>
    [file, change(readFileSync(file, 'utf8'))] as const;
  const renamed = (s: string) =>
    s.replace(/(\/pwa\/[a-z0-9-]+?)-[0-9a-f]{8}\.png/g, `$1-${logo.digest}.png`);
  const texts = new Map<string, string>([
    edit('packages/kit/src/platform/notifications.ts', (s) =>
      s.replace(/const LOGO = '[0-9a-f]{8}'/, `const LOGO = '${logo.digest}'`),
    ),
    edit(`${WEB}/manifest.webmanifest`, renamed),
    edit(`${ANDROID}/raw/web_app_manifest.json`, renamed),
    edit('apps/android/twa-manifest.json', renamed),
    edit(`${ANDROID}/values/colors.xml`, (s) =>
      s.replace(/(<color name="brand">)#\w+/, `$1${logo.color.toUpperCase()}`),
    ),
    [`${ANDROID}/drawable-anydpi/ic_notification_icon.xml`, vector(logo)],
  ]);
  return { drawings, texts };
}

export const webIcons = () =>
  readdirSync(WEB)
    .filter((f) => f.endsWith('.png'))
    .map((f) => join(WEB, f))
    .sort();

export async function writeIcons() {
  const { drawings, texts } = icons();
  for (const f of webIcons()) rmSync(f);
  for (const { file, svg, opaque } of drawings) writeFileSync(file, await rasterize(svg, opaque));
  for (const [file, text] of texts) writeFileSync(file, text);
  console.log(`Wrote ${drawings.length} icons.`);
}
