// Adds the manifest and icons to a built web app and generates its /sw.js.
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { build as esbuild } from 'esbuild';
import type { Rollup } from 'vite';
import { APP_ICONS } from 'zolvery/platform';
import type { Build } from './shared';

const here = () => resolve('apps/web/pwa');

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

const bundle = async (b: Build) =>
  (
    await esbuild({
      entryPoints: [join(here(), 'sw.ts')],
      bundle: true,
      write: false,
      format: 'iife',
      target: 'es2022',
      minify: true,
      define: { BUILD: JSON.stringify(b) },
      logLevel: 'warning',
    })
  ).outputFiles[0].text;

/** Files only reached through a dynamic import, such as an editor. */
export function lazyFiles(output: (Rollup.OutputChunk | Rollup.OutputAsset)[]): Set<string> {
  const chunks = new Map(
    output.flatMap((f) => (f.type === 'chunk' ? [[f.fileName, f] as const] : [])),
  );
  const filesOf = (c: Rollup.OutputChunk) => [
    c.fileName,
    ...(c.viteMetadata?.importedCss ?? []),
    ...(c.viteMetadata?.importedAssets ?? []),
  ];
  const eager = new Set<string>();
  const visit = (name: string) => {
    const c = chunks.get(name);
    if (!c || eager.has(name)) return;
    for (const f of filesOf(c)) eager.add(f);
    c.imports.forEach(visit);
  };
  for (const c of chunks.values()) if (c.isEntry) visit(c.fileName);
  return new Set(
    [...chunks.values()].flatMap(filesOf).flatMap((f) => (eager.has(f) ? [] : [`/${f}`])),
  );
}

/** `commit` names the source in the page. It stays out of the id, so equal output is one build. */
export async function buildPwa(out: string, lazy: Set<string>, commit: string | null = null) {
  mkdirSync(join(out, 'pwa'), { recursive: true });
  for (const f of readdirSync(join(here(), 'public')))
    copyFileSync(join(here(), 'public', f), join(out, f.endsWith('.webmanifest') ? f : `pwa/${f}`));

  const all = walk(out)
    .map((f) => `/${relative(out, f).split(sep).join('/')}`)
    .filter((f) => f !== '/index.html' && f !== '/sw.js' && !f.endsWith('.map'))
    .sort();
  const index = join(out, 'index.html');
  const html = readFileSync(index, 'utf8');
  const hash = createHash('sha256')
    .update(html)
    .update(await bundle({ id: '', precache: [], lazy: [] }));
  for (const f of all) hash.update(f).update(readFileSync(join(out, f)));
  const id = hash.digest('hex').slice(0, 16);
  writeFileSync(
    index,
    html
      // For browsers that can't show the SVG favicon.
      .replace(
        '<link rel="icon"',
        `<link rel="icon" type="image/png" sizes="48x48" href="${APP_ICONS.favicon}" />
    <link rel="icon"`,
      )
      .replace(
        '</head>',
        `  <link rel="manifest" href="/manifest.webmanifest" />
    <link rel="apple-touch-icon" href="${APP_ICONS.touch}" />
    <meta name="zolvery-build" content="${id}" />${commit ? `\n    <meta name="zolvery-commit" content="${commit}" />` : ''}\n  </head>`,
      ),
  );
  const b = { id, precache: all.filter((f) => !lazy.has(f)), lazy: all.filter((f) => lazy.has(f)) };
  writeFileSync(join(out, 'sw.js'), await bundle(b));
}
