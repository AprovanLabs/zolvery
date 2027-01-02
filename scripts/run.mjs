// Runs a TypeScript script. Workspace code is bundled in; packages stay external.
import { builtinModules } from 'node:module';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const workspace = /^(zolvery|@zolvery\/)/;

export async function run(entry) {
  const outfile = `node_modules/.cache/zolvery/${entry.replace(/\W/g, '_')}.mjs`;
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    logLevel: 'warning',
    // Lets a script load a game, whose `.txt` data is text and whose styles don't matter.
    loader: { '.txt': 'text', '.css': 'empty' },
    plugins: [
      {
        name: 'external',
        setup(b) {
          b.onResolve({ filter: /^[^./]/ }, async (a) => {
            if (a.pluginData || workspace.test(a.path) || a.path.startsWith('#')) return;
            if (a.path.startsWith('node:') || builtinModules.includes(a.path))
              return { external: true };
            const r = await b.resolve(a.path, {
              resolveDir: a.resolveDir,
              kind: a.kind,
              pluginData: true,
            });
            return { path: r.path, external: true };
          });
        },
      },
    ],
  });
  return import(pathToFileURL(outfile).href);
}
