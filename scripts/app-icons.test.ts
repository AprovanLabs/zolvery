import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { APP_ICONS } from 'zolvery/platform';
import { readLogo } from '../apps/server/src/previews/logo';
import { icons, webIcons } from './app-icons';

const stale = 'Run `pnpm icons` to redraw the icons from the logo';

it('draws every icon from the current logo', () => {
  const { drawings, texts } = icons();
  for (const [file, text] of texts)
    expect(readFileSync(file, 'utf8'), `${file}: ${stale}`).toBe(text);
  expect(webIcons(), stale).toEqual(
    drawings
      .map((d) => d.file)
      .filter((f) => f.startsWith('apps/web/'))
      .sort(),
  );
  for (const { file, svg, opaque } of drawings) {
    const png = readFileSync(file);
    const [, w, h] = /width="(\d+)" height="(\d+)"/.exec(svg)!;
    expect([png.readUInt32BE(16), png.readUInt32BE(20)], file).toEqual([+w, +h]);
    // App stores refuse icons with an alpha channel.
    if (opaque) expect(png[25], file).toBe(2);
  }
});

it('keeps the tile inside every wide iMessage icon', () => {
  const { color } = readLogo();
  const wide = icons().drawings.filter(({ file }) => {
    const png = readFileSync(file);
    return file.includes('.stickersiconset/') && png.readUInt32BE(16) > png.readUInt32BE(20);
  });
  expect(wide.length).toBeGreaterThan(0);
  for (const { file, svg } of wide) {
    // The first pixel follows the header and one filter byte, and no filter changes it.
    const png = readFileSync(file);
    const rows = inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));
    const corner = `#${rows.subarray(1, 4).toString('hex')}`;
    expect(corner, `${file}: ${stale}`).not.toBe(color);
    expect(svg, `${file}: ${stale}`).toContain(`fill="${corner}"`);
  }
});

it('offers the current icons to browsers and the Android app', () => {
  const read = (f: string) => JSON.parse(readFileSync(f, 'utf8'));
  const manifest = read('apps/web/pwa/public/manifest.webmanifest');
  expect(manifest.icons.map((i: { src: string }) => i.src)).toEqual([
    APP_ICONS.small,
    APP_ICONS.large,
    APP_ICONS.maskable,
  ]);
  const twa = read('apps/android/twa-manifest.json');
  expect(twa.iconUrl).toBe(`https://zolvery.com${APP_ICONS.large}`);
  expect(twa.maskableIconUrl).toBe(`https://zolvery.com${APP_ICONS.maskable}`);
});
