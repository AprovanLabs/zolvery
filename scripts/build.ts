import { existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { createSandbox } from '@zolvery/sandbox';
import { build } from 'esbuild';
import { build as viteBuild } from 'vite';
import { buildKit, packGame, readGame } from 'zolvery/compile';
import { sandboxRules } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import type { BuiltGame } from '../apps/server/src/core/catalog';

const dist = resolve('dist');
const server = resolve('apps/server/src');
const wasm = createRequire(resolve('packages/sandbox/package.json')).resolve(
  'quickjs-wasi/quickjs.wasm',
);

async function buildGames() {
  const kit = await buildKit(resolve('packages/kit/src'));
  const sandbox = await createSandbox({ wasm: await readFile(wasm) });
  const out = join(dist, 'games');
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  await writeFile(join(dist, 'kit.json'), JSON.stringify(kit));

  const index: BuiltGame[] = [];
  for (const slug of (await readdir('games')).sort()) {
    const g = await packGame(await readGame(join('games', slug)), kit, sandbox).catch((e) => {
      throw new Error(`games/${slug}: ${e.message}`);
    });
    const { hasBot, realtime, daily } = g.manifest;
    if (hasBot && !realtime && (!daily || daily.generated)) {
      // The same rules must also finish a match inside the sandbox's limits.
      const m = await play(sandboxRules(sandbox, g.rules));
      await m.autoplay('hard').catch((e) => {
        throw new Error(`games/${slug}: ${e.message}`);
      });
    }
    const dir = join(out, g.version);
    await mkdir(dir);
    await writeFile(join(dir, 'rules.js'), g.rules);
    await writeFile(join(dir, 'frame.html'), g.frame.html);
    if (g.icon) await writeFile(join(dir, 'icon'), g.icon.data);
    index.push({
      slug,
      version: g.version,
      author: 'Zolvery',
      ownerId: null,
      icon: g.icon ? `/g/${g.version}/icon` : null,
      iconType: g.icon?.type ?? null,
      manifest: g.manifest,
      frame: `/f/${g.version}`,
      frameHeaders: g.frame.headers,
      rules: `/g/${g.version}/rules.js`,
      guide: g.guide,
    });
  }
  await writeFile(join(out, 'index.json'), JSON.stringify(index));
}

async function buildServer() {
  const features = (await readdir(server))
    .sort()
    .map((d) => join(server, d, 'index.ts'))
    .filter((f) => existsSync(f));
  const list =
    features.map((f, i) => `import f${i} from ${JSON.stringify(f)};`).join('\n') +
    `\nexport default [${features.map((_, i) => `f${i}`).join(',')}];`;
  await build({
    entryPoints: { server: join(server, 'main.ts'), worker: join(server, 'worker.ts') },
    outdir: dist,
    outExtension: { '.js': '.mjs' },
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    minifySyntax: true,
    // esbuild is loaded only when the server compiles a game.
    external: ['esbuild'],
    banner: {
      js: "import{createRequire as __cr}from'node:module';const require=__cr(import.meta.url);",
    },
    plugins: [
      {
        name: 'features',
        setup(b) {
          b.onResolve({ filter: /^virtual:features$/ }, () => ({
            path: 'features',
            namespace: 'v',
          }));
          b.onLoad({ filter: /.*/, namespace: 'v' }, () => ({
            contents: list,
            resolveDir: server,
          }));
        },
      },
    ],
    logLevel: 'warning',
  });
  await copyFile(wasm, join(dist, 'quickjs.wasm'));
}

export async function buildAll({ web = true } = {}) {
  await mkdir(dist, { recursive: true });
  await buildGames();
  await buildServer();
  if (web) await viteBuild({ root: resolve('apps/web'), logLevel: 'warn' });
}
