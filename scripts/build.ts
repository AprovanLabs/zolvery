import { existsSync } from 'node:fs';
import { copyFile, cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createSandbox } from '@aprovan/rules-sandbox';
import { build } from 'esbuild';
import { build as viteBuild } from 'vite';
import { buildKit, packGame, readGame } from 'zolvery/compile';
import { autoplayInSandbox, canSelfPlay, encodeSource, localCrossCheck } from 'zolvery/maker';
import { buildReference, buildTypes } from 'zolvery/maker/types';
import type { BuiltGame } from '../apps/server/src/core/catalog';
import { buildPwa, lazyFiles } from '../apps/web/pwa/build';

const dist = resolve('dist');
const server = resolve('apps/server/src');
const wasm = createRequire(
  createRequire(import.meta.url).resolve('@aprovan/rules-sandbox/package.json'),
).resolve('quickjs-wasi/quickjs.wasm');

async function buildGames() {
  const kit = await buildKit(resolve('packages/kit/src'));
  const sandbox = await createSandbox({ wasm: await readFile(wasm) });
  const out = join(dist, 'games');
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  await writeFile(join(dist, 'kit.json'), JSON.stringify(kit));
  const declared = await buildTypes(resolve('packages/kit/src'));
  const types = JSON.stringify(declared);
  await writeFile(
    join(dist, 'assist.md'),
    buildReference(resolve('packages/kit/src'), declared, await readFile('DESIGN.md', 'utf8')),
  );
  await writeFile(join(dist, 'types.json'), types);
  await writeFile(join(dist, 'types.json.gz'), gzipSync(types));

  const index: BuiltGame[] = [];
  for (const slug of (await readdir('games')).sort()) {
    const source = await readGame(join('games', slug));
    const g = await packGame(source, kit, sandbox).catch((e) => {
      throw new Error(`games/${slug}: ${e.message}`);
    });
    if (canSelfPlay(g.manifest)) {
      // The same rules must also finish a match inside the sandbox's limits.
      await autoplayInSandbox(sandbox, g.rules).catch((e) => {
        throw new Error(`games/${slug}: ${e.message}`);
      });
    }
    // Real-time games must replay the same in the sandbox as in native code.
    await localCrossCheck(sandbox)
      .run(g, source)
      .catch((e) => {
        throw new Error(`games/${slug}: ${e.message}`);
      });
    const dir = join(out, g.version);
    await mkdir(dir);
    await writeFile(join(dir, 'rules.js'), g.rules);
    await writeFile(join(dir, 'frame.html'), g.frame.html);
    if (g.icon) await writeFile(join(dir, 'icon'), g.icon.data);
    // Kept so makers can remix first-party games.
    await writeFile(join(dir, 'source.json'), JSON.stringify(encodeSource(source)));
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
    entryPoints: {
      server: join(server, 'main.ts'),
      worker: join(server, 'worker.ts'),
      cli: resolve('packages/cli/src/main.ts'),
      backup: resolve('deploy/backup-cli.ts'),
    },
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

/** Copies esbuild beside the server, which compiles makers' games. */
async function shipCompiler() {
  const from = dirname(
    createRequire(resolve('packages/kit/package.json')).resolve('esbuild/package.json'),
  );
  const pkg = `@esbuild/${process.platform}-${process.arch}`;
  const bin = dirname(createRequire(join(from, 'package.json')).resolve(`${pkg}/package.json`));
  const to = join(dist, 'node_modules');
  await rm(to, { recursive: true, force: true });
  for (const f of ['package.json', 'LICENSE.md', 'lib/main.js'])
    await cp(join(from, f), join(to, 'esbuild', f));
  await cp(bin, join(to, pkg), { recursive: true, dereference: true });
}

export async function buildAll({ web = true } = {}) {
  await mkdir(dist, { recursive: true });
  await buildGames();
  await buildServer();
  await shipCompiler();
  if (web) {
    const built = await viteBuild({ root: resolve('apps/web'), logLevel: 'warn' });
    const output = [built].flat().flatMap((o) => ('output' in o ? o.output : []));
    await buildPwa(join(dist, 'web'), lazyFiles(output));
  }
}
