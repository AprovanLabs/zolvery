import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { build as viteBuild } from 'vite';
import {
  artFiles,
  buildKit,
  earlierRules,
  packData,
  packGame,
  readData,
  readGame,
} from 'zolvery/compile';
import { encodeSource } from 'zolvery/maker';
import { buildReference, buildTypes } from 'zolvery/maker/types';
import {
  batchProblem,
  dayContent,
  type Generator,
  hasMeta,
  LISTING_FILE,
  PRERENDERED_FILE,
  playerContentProblem,
  playerContentWithin,
  readListing,
  resolvePreset,
} from 'zolvery/platform';
import {
  type DataFiles,
  fitsWidget,
  hasMini,
  hasWidget,
  loaderOf,
  type MiniListing,
  miniListing,
  type PreviewKind,
  tryPreview,
} from 'zolvery/runtime';
import { type Feature, order } from '../apps/server/src/core/app';
import { type BuiltGame, contentDigest, rulesDigest } from '../apps/server/src/core/catalog';
import { scopesOf } from '../apps/server/src/core/db/remote';
import routes from '../apps/server/src/core/routes';
import { GENERATORS_FILE } from '../apps/server/src/generate';
import { generatorProblem } from '../apps/server/src/generate/config';
import { screen } from '../apps/server/src/generate/prompt';
import { trialConfig } from '../apps/server/src/generate/prove';
import {
  figureArt,
  gameArt,
  gameCard,
  gameIcon,
  gameIconPng,
  gameTile,
  siteCard,
} from '../apps/server/src/previews/build';
import {
  GAME_ART,
  GAME_CARD,
  GAME_ICON,
  GAME_ICON_PNG,
  GAME_TILE,
  SITE_CARD,
} from '../apps/server/src/previews/files';
import { BATCHES_DIR, batchFiles, readBatch } from '../apps/server/src/supply';
import { buildPrerendered } from '../apps/web/prerender/build';
import { buildPwa, lazyFiles } from '../apps/web/pwa/build';
import { commitAt } from './commit';
import { type Checker, checkers, checkRules, wasm } from './game-checks';
import { buildMakers } from './makers';

const dist = resolve('dist');
const server = resolve('apps/server/src');

/** Games that passed these checks before, and what was found out about mini games. */
const passedFile = resolve('node_modules/.cache/zolvery/passed.json');
let checking = true;
const spentSince = (rules: Checker, ms: number) => {
  const from = rules.spent();
  return () => rules.spent() - from > ms;
};

let newChecker: () => Checker;

/**
 * Bundles `<feature>/games/<slug>.ts` into one module for the server. These
 * files sit outside the games, so changing them leaves matches alone.
 */
async function buildPerGame<T>(games: BuiltGame[], feature: string, file: string) {
  const dir = join(server, feature, 'games');
  const slugs = (await readdir(dir))
    .filter((f) => /^[^.]+\.ts$/.test(f))
    .map((f) => f.slice(0, -3));
  const made = slugs.sort().map((slug) => {
    const g = games.find((x) => x.slug === slug);
    if (!g) throw new Error(`${feature}/games/${slug}.ts names no game`);
    return g;
  });
  const outfile = join(dist, file);
  await build({
    stdin: {
      contents: `${made.map((g, i) => `import g${i} from ${JSON.stringify(join(dir, `${g.slug}.ts`))};`).join('\n')}
export default {${made.map((g, i) => `${JSON.stringify(g.slug)}: g${i}`).join(',')}};`,
      resolveDir: resolve('.'),
    },
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    loader: { '.txt': 'text' },
    plugins: [
      {
        name: 'rules-only',
        setup(b) {
          // The same helpers a game's rules get, without views.
          b.onResolve({ filter: /^zolvery$/ }, () => ({
            path: resolve('packages/kit/src/runtime/guest.ts'),
          }));
        },
      },
    ],
    logLevel: 'warning',
  });
  const all: Record<string, T> = (await import(pathToFileURL(outfile).href)).default;
  return made.map((g) => ({ g, made: all[g.slug] }));
}

/** The server loads generators only when generation is on. */
async function buildGenerators(games: BuiltGame[]) {
  for (const { g, made } of await buildPerGame<Generator>(games, 'generate', GENERATORS_FILE)) {
    const bad = generatorProblem(made, g.manifest);
    if (bad) throw new Error(`generate/games/${g.slug}.ts: ${bad}`);
  }
}

/** Copies batches of puzzles for review, after checking that each game can play them. */
async function buildBatches(games: BuiltGame[]) {
  const from = join(server, 'supply', 'batches');
  const to = join(dist, BATCHES_DIR);
  await rm(to, { recursive: true, force: true });
  const files = await batchFiles(from);
  if (!files.length) return;
  await mkdir(to, { recursive: true });
  const rules = newChecker();
  try {
    for (const f of files) {
      const fail = (why: string): never => {
        throw new Error(`supply/batches/${f}: ${why}`);
      };
      const b = await readBatch(join(from, f));
      const bad = batchProblem(b);
      if (bad) fail(bad);
      if (f !== `${b.id}.json`) fail('name the file after the batch id');
      const g = games.find((x) => x.slug === b.game) ?? fail('no such game');
      if (b.items.length < b.per) fail(`needs at least ${b.per} items`);
      const play = rules.rules(await readFile(join(dist, 'games', g.version, 'rules.js'), 'utf8'));
      for (let i = 0; i < b.items.length; i += b.per) {
        const at = Math.min(i, b.items.length - b.per);
        const part = b.items.slice(at, at + b.per);
        const content = dayContent(
          b.per,
          part.map((d) => d.content),
        );
        try {
          await play.call(
            'start',
            trialConfig(g.manifest, '00'.repeat(32), '2027-01-01', screen(content, true)),
          );
        } catch (e) {
          fail(`${part.map((d) => d.id).join(', ')}: ${(e as Error).message}`);
        }
      }
      await writeFile(join(to, f), JSON.stringify(b));
    }
  } finally {
    rules.close();
  }
}

async function buildGames() {
  const kit = await buildKit(resolve('packages/kit/src'));
  const earlier = await earlierRules(resolve('packages/kit/src'), kit);
  const out = join(dist, 'games');
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  await writeFile(join(dist, 'kit.json'), JSON.stringify(kit));
  const declared = await buildTypes(resolve('packages/kit/src'));
  const types = JSON.stringify(declared);
  await writeFile(
    join(dist, 'assist.md'),
    await buildReference(resolve('packages/kit/src'), declared),
  );
  await writeFile(join(dist, 'types.json'), types);
  await writeFile(join(dist, 'types.json.gz'), gzipSync(types));

  // This bundle holds the checks themselves, so any change to them rechecks every game.
  const salt = createHash('sha256')
    .update(await readFile(new URL(import.meta.url)))
    .update(JSON.stringify(kit.harness))
    .update(await readFile('pnpm-lock.yaml'))
    .update(process.versions.node)
    .digest('hex');
  type Verdicts = Record<string, PreviewKind | null>;
  const cached:
    | string[]
    | { passed: string[]; mini: Record<string, MiniListing>; preview?: Verdicts } = await readFile(
    passedFile,
    'utf8',
  ).then(JSON.parse, () => []);
  const before = new Set<string>(Array.isArray(cached) ? cached : cached.passed);
  const known = Array.isArray(cached) ? {} : cached.mini;
  const judged: Verdicts = (Array.isArray(cached) ? {} : cached.preview) ?? {};
  const passed: string[] = [];
  const minis: Record<string, MiniListing> = {};
  const verdicts: Verdicts = {};
  const save = async (keys: Iterable<string>, mini = minis, preview = verdicts) => {
    if (!checking) return;
    await mkdir(dirname(passedFile), { recursive: true });
    await writeFile(passedFile, JSON.stringify({ passed: [...new Set(keys)], mini, preview }));
  };

  const buildOne = async (slug: string, rules: Checker): Promise<BuiltGame> => {
    const source = await readGame(join('games', slug));
    const fail = (e: Error): never => {
      throw new Error(`games/${slug}: ${e.message}`);
    };
    // Listing details sit beside the game, so editing them leaves its version alone.
    const listing = source[LISTING_FILE];
    delete source[LISTING_FILE];
    let listed: ReturnType<typeof readListing> | null = null;
    try {
      if (listing !== undefined) listed = readListing(String(listing));
    } catch (e) {
      fail(e as Error);
    }
    let data: DataFiles = {};
    try {
      data = readData(join('games', slug));
    } catch (e) {
      fail(e as Error);
    }
    const kept = Object.keys(data).length > 0;
    const g = await packGame(source, kit, rules, { data, earlier }).catch(fail);
    const unsaid = playerContentProblem(g.manifest, listed ?? {});
    if (unsaid) fail(new Error(unsaid));
    const chat = listed?.app?.chat;
    if (chat) {
      try {
        resolvePreset(g.manifest, chat);
      } catch (e) {
        fail(e as Error);
      }
    }
    const packed = JSON.stringify(encodeSource(source));
    const key = createHash('sha256').update(salt).update(g.version).update(packed).digest('hex');
    if (checking) {
      if (!before.has(key)) await checkRules(rules, kit, source, data).catch(fail);
      passed.push(key);
    }
    let mini: MiniListing | undefined;
    if (listed?.app && fitsWidget(g.manifest) && (hasMini(g.rules) || hasWidget(g.rules))) {
      mini =
        known[key] ??
        (await miniListing(
          rules.rules(g.rules, kept ? loaderOf(data) : undefined),
          g.manifest,
          spentSince(rules, 2500),
        ).catch((e) => {
          if (checking && hasMini(g.rules)) return fail(e);
          // A widget that can't be tried here is only left off watches.
          return { own: hasMini(g.rules), watch: false };
        }));
      minis[key] = mini;
    }
    let preview: PreviewKind | null = null;
    if (
      !mini?.voiceOnly &&
      (hasMini(g.rules) || hasWidget(g.rules)) &&
      playerContentWithin({ ownerId: null, playerContent: listed?.playerContent }, 'limited')
    ) {
      preview =
        judged[key] !== undefined
          ? judged[key]
          : await tryPreview(rules.rules(g.rules, kept ? loaderOf(data) : undefined), g.manifest, {
              stop: spentSince(rules, 20_000),
            }).then(
              (t) => t.kind ?? null,
              // A game that can't be tried here keeps its summary's card.
              () => null,
            );
      verdicts[key] = preview;
    }
    const dir = join(out, g.version);
    await mkdir(dir);
    await writeFile(join(dir, 'rules.js'), g.rules);
    await writeFile(join(dir, 'frame.html'), g.frame.html);
    let tile: string | undefined;
    if (g.icon) {
      await writeFile(join(dir, 'icon'), g.icon.data);
      await writeFile(join(dir, GAME_CARD), await gameCard(g.icon).catch(fail));
      const pixels = await gameIcon(g.icon).catch(fail);
      await writeFile(join(dir, GAME_ICON), pixels);
      await writeFile(join(dir, GAME_ICON_PNG), gameIconPng(pixels));
      // Every game gets one, since a widget can follow a match of any game.
      const drawn = gameTile(pixels);
      if (drawn) {
        await writeFile(join(dir, GAME_TILE), drawn);
        tile = contentDigest('image/png', drawn);
      }
    }
    const art = Object.entries(artFiles(source));
    if (art.length && hasMini(g.rules)) {
      await mkdir(join(dir, GAME_ART));
      for (const [name, file] of art) {
        const px = await gameArt(file).catch((e) => fail(new Error(`art/${name}: ${e.message}`)));
        await writeFile(join(dir, GAME_ART, `${name}.rgba`), px);
      }
    }
    if (kept) {
      // Makers' games can't carry data, so there is no source to remix.
      for (const [k, text] of Object.entries(data)) {
        const file = join(dir, 'data', `${k}.json`);
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, text);
      }
      await writeFile(join(dir, 'data.json'), packData(data));
    } else {
      // Kept so makers can remix first-party games, without the mini view only those have.
      const { 'mini.ts': _, ...open } = JSON.parse(packed);
      await writeFile(join(dir, 'source.json'), _ === undefined ? packed : JSON.stringify(open));
    }
    return {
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
      earlierRules: rulesDigest(g.earlier!),
      ...(mini ? { mini } : {}),
      ...(preview ? { preview } : {}),
      ...(tile ? { tile } : {}),
      ...(kept ? { data: true as const } : {}),
      ...(listed && hasMeta(listed.meta) ? { meta: listed.meta } : {}),
      ...(listed?.curation.featured ? { featured: true as const } : {}),
      ...(listed?.curation.collections?.length ? { collections: listed.curation.collections } : {}),
      ...(listed?.formerly ? { formerly: listed.formerly } : {}),
      ...(listed?.app ? { app: listed.app } : {}),
      ...(listed?.playerContent ? { playerContent: listed.playerContent } : {}),
    };
  };

  const slugs = (await readdir('games')).sort();
  const index: BuiltGame[] = [];
  newChecker = await checkers();
  const workers = Array.from(
    { length: Math.min(8, availableParallelism(), slugs.length) },
    newChecker,
  );
  let next = 0;
  try {
    await Promise.all(
      workers.map(async (rules) => {
        while (next < slugs.length) {
          const i = next++;
          index[i] = await buildOne(slugs[i], rules).catch((e) => {
            next = slugs.length;
            throw e;
          });
        }
      }),
    );
  } catch (e) {
    await save([...before, ...passed], { ...known, ...minis }, { ...judged, ...verdicts });
    throw e;
  } finally {
    for (const w of workers) w.close();
  }
  await save(passed);
  const taken = new Set(slugs);
  for (const g of index)
    for (const old of g.formerly ?? []) {
      if (taken.has(old)) throw new Error(`games/${g.slug}: formerly names ${old}, which is taken`);
      taken.add(old);
    }
  await buildGenerators(index);
  await buildBatches(index);
  await buildMakers(dist, index, newChecker);
  await writeFile(join(out, SITE_CARD), await siteCard());
  await mkdir(join(out, GAME_ART));
  for (const [name, px] of await figureArt())
    await writeFile(join(out, GAME_ART, `${name}.rgba`), px);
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
  // zolvery-backup needs the migrations alone, without the code of every feature.
  const found = join(dist, 'features.mjs');
  await build({
    stdin: { contents: list, resolveDir: server },
    outfile: found,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    external: ['esbuild', 'pg-native'],
    banner: {
      js: "import{createRequire as __cr}from'node:module';const require=__cr(import.meta.url);",
    },
    logLevel: 'warning',
  });
  let migrations: string;
  try {
    const all: Feature[] = (await import(pathToFileURL(found).href)).default;
    migrations = JSON.stringify(scopesOf(order([routes, ...all])));
  } finally {
    await rm(found, { force: true });
  }
  await build({
    entryPoints: {
      server: join(server, 'main.ts'),
      worker: join(server, 'worker.ts'),
      backup: resolve('deploy/backup-cli.ts'),
    },
    outdir: dist,
    outExtension: { '.js': '.mjs' },
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    minifySyntax: true,
    // esbuild is loaded only when the server compiles a game. pg never loads pg-native.
    external: ['esbuild', 'pg-native'],
    define: { ZOLVERY_MIGRATIONS: JSON.stringify(migrations) },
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

/**
 * `check: false` skips the publish checks. The output is the same, so it suits
 * a build of games that another build of the same commit checks.
 */
export async function buildAll({ web = true, check = true } = {}) {
  checking = check;
  await mkdir(dist, { recursive: true });
  await buildServer();
  await buildGames();
  await shipCompiler();
  if (web) {
    const built = await viteBuild({ root: resolve('apps/web'), logLevel: 'warn' });
    const output = [built].flat().flatMap((o) => ('output' in o ? o.output : []));
    await buildPwa(join(dist, 'web'), lazyFiles(output), commitAt(resolve('.')));
    await buildPrerendered(join(dist, PRERENDERED_FILE));
  }
}
