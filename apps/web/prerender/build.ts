// Writes the prerendered pages the server puts in its HTML.
import { execFile } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { build } from 'vite';

/** The little of a browser that the app's modules touch as they load. */
const browser = `
globalThis.window = globalThis;
globalThis.addEventListener = globalThis.removeEventListener = () => {};
globalThis.location = new URL('https://zolvery.invalid/');
globalThis.history = { state: null, replaceState() {}, pushState() {} };
`;

const SHIM = '\0prerender-react';
/** React for prerendering, so stores need no separate snapshot for it. */
const shim = `
import React from 'react';
export * from 'react';
export default React;
export const useSyncExternalStore = (watch, get, first = get) =>
  React.useSyncExternalStore(watch, get, first);
`;

export async function buildPrerendered(file: string) {
  const here = resolve('apps/web/prerender');
  // Inside node_modules, where Node finds React.
  const dir = resolve(`node_modules/.cache/zolvery/prerender-${process.pid}`);
  try {
    await build({
      root: resolve('apps/web'),
      logLevel: 'warn',
      plugins: [
        {
          name: 'prerender-react',
          enforce: 'pre',
          resolveId: (id, from) =>
            id === 'react' && from && from !== SHIM && !from.includes('node_modules') ? SHIM : null,
          load: (id) => (id === SHIM ? shim : null),
        },
      ],
      ssr: { noExternal: ['zolvery'] },
      build: {
        ssr: join(here, 'render.tsx'),
        outDir: dir,
        emptyOutDir: true,
        rollupOptions: { output: { entryFileNames: 'render.mjs' } },
      },
    });
    const entry = pathToFileURL(join(dir, 'render.mjs')).href;
    await promisify(execFile)(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `${browser}await import(${JSON.stringify(entry)});`,
        '--',
        file,
      ],
      { timeout: 120_000 },
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
