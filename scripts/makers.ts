// Bundles the code generators that `scripts/puzzles/<slug>.ts` opts in with
// `export const supply = {...}`, and tries them as the server will run them.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { builtinModules } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { build, type Plugin } from 'esbuild';
import { readData } from 'zolvery/compile';
import {
  addDays,
  deriveSeed,
  type Json,
  loaderOf,
  type Manifest,
  type Rules,
} from 'zolvery/runtime';
import { BUDGET } from '../apps/server/src/core/config';
import { requestProblem } from '../apps/server/src/generate/config';
import { type Maker, type MakerInfo, REPEAT } from '../apps/server/src/generate/maker';
import { MAKERS_DIR, MAKERS_INDEX, openWorker } from '../apps/server/src/generate/makers';
import { screen } from '../apps/server/src/generate/prompt';
import { prove, trialConfig } from '../apps/server/src/generate/prove';
import type { Checker } from './game-checks';

const kit = resolve('packages/kit/src');
const generate = resolve('apps/server/src/generate');
const scripts = resolve('scripts/puzzles');
const bank = join(scripts, 'bank.ts');
const OPT_IN = /^export const supply\s*=/m;
/** Node modules a generator may use. */
const ALLOWED = ['crypto', 'util', 'assert', 'buffer', 'path', 'url', 'zlib'];

export const optsIn = (source: string) => OPT_IN.test(source);

/** Where `chance` and the kit's searches let the worker rest. */
const PACED: Record<string, string[]> = {
  [join(kit, 'runtime/chance.ts')]: ['if (b !== blockAt) {'],
  [join(kit, 'play/search.ts')]: ['spend(n = 1) {'],
  [join(kit, 'play/explore.ts')]: [
    'search: for (let i = 0; i < states.length; i++) {',
    'for (const move of list) {',
    'for (let k = 0; k < depth && !won; k++) {',
  ],
};

const shim: Plugin = {
  name: 'maker',
  setup(b) {
    b.onResolve({ filter: /^zolvery$/ }, () => ({ path: join(kit, 'runtime/guest.ts') }));
    b.onResolve({ filter: /^zolvery\/runtime$/ }, (a) =>
      a.importer.startsWith(generate) ? { path: join(kit, 'runtime/chance.ts') } : undefined,
    );
    b.onResolve({ filter: /^[^./]/ }, (a) => {
      const name = a.path.replace(/^node:/, '').split('/')[0];
      if (!a.path.startsWith('node:') && !builtinModules.includes(name)) return;
      // Only what `fill` and `vet` use to write banks.
      if (a.importer === bank) return { path: name, namespace: 'offline' };
      if (a.importer.startsWith(generate) || ALLOWED.includes(name)) return;
      return {
        errors: [
          {
            text: `A generator with supply can't import ${a.path}. Move work done only by pnpm puzzles to <slug>-offline.ts`,
          },
        ],
      };
    });
    b.onLoad({ filter: /.*/, namespace: 'offline' }, () => ({
      contents: 'module.exports = {};',
      loader: 'js',
    }));
    b.onLoad({ filter: /bank\.ts$/ }, async (a) => {
      if (a.path !== bank) return;
      const text = await readFile(bank, 'utf8');
      const head = /export async function fill\(slug: string, maker: Maker\) \{/;
      if (!head.test(text)) throw new Error('scripts/puzzles/bank.ts: fill has changed shape');
      return {
        contents: text.replace(
          head,
          '$&\n  (globalThis as any).__fill = maker;\n  if (maker) return;',
        ),
        loader: 'ts',
      };
    });
    b.onLoad({ filter: /(chance|search|explore)\.ts$/ }, async (a) => {
      const spots = PACED[a.path];
      if (!spots) return;
      let text = await readFile(a.path, 'utf8');
      // Resting is a courtesy, so a search that changed shape only goes unpaced.
      for (const at of spots) text = text.replace(at, `${at} (globalThis as any).__pace?.();`);
      return { contents: text, loader: 'ts' };
    });
  },
};

/** Lines of the bank `fill` wrote for a game. */
async function shipped(slug: string): Promise<string[]> {
  const dir = resolve('games', slug);
  const lines: string[] = [];
  if (existsSync(join(dir, 'puzzles.txt')))
    lines.push(...(await readFile(join(dir, 'puzzles.txt'), 'utf8')).split('\n'));
  for (const level of ['easy', 'medium', 'hard']) {
    const sub = join(dir, 'data', level);
    if (!existsSync(sub)) continue;
    for (const f of (await readdir(sub)).sort()) {
      if (!f.endsWith('.json')) continue;
      const list = JSON.parse(await readFile(join(sub, f), 'utf8'));
      if (Array.isArray(list)) lines.push(...list.filter((p) => typeof p === 'string'));
    }
  }
  return lines.map((l) => l.trim()).filter(Boolean);
}

/** Bundles one generator as a worker and returns its code. */
export async function bundleMaker(slug: string, entry = join(scripts, `${slug}.ts`)) {
  const lines = await shipped(slug);
  const out = await build({
    stdin: {
      contents: `import { supply } from ${JSON.stringify(entry)};
import { serveMaker } from ${JSON.stringify(join(generate, 'maker-worker.ts'))};
serveMaker(${JSON.stringify(slug)}, supply, globalThis.__fill ?? null, ${JSON.stringify(lines.join('\n'))});`,
      resolveDir: resolve('.'),
    },
    write: false,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    minifySyntax: true,
    minifyWhitespace: true,
    loader: { '.txt': 'text', '.css': 'empty' },
    plugins: [shim],
    logLevel: 'silent',
  }).catch((e) => {
    throw new Error(e.errors?.map((x: any) => x.text).join('; ') ?? e.message);
  });
  return out.outputFiles[0].text;
}

/** Opens a generator for checking, without rests and with time to spare on a busy machine. */
export const openForCheck = (file: string, slack = 2) =>
  openWorker(file, {
    rest: 0,
    cpuMs: BUDGET.requests.cpuMs * slack,
    wallMs: BUDGET.requests.cpuMs * slack * 4,
    stopBytes: Infinity,
  });

/** Makes and proves one instance for `day`, as the server does. */
export async function tryMaker(
  maker: Maker & { info: MakerInfo },
  rules: Rules,
  manifest: Manifest,
  day: string,
  recent: Json[] = [],
  seed?: string,
): Promise<Json> {
  const s = seed ?? (await deriveSeed('zolvery-supply', manifest.name, day));
  const start = (content?: Json) => rules.call('start', trialConfig(manifest, s, day, content));
  const builtIn = (await start()).content;
  const { content, moves } = await maker.make({ day, seed: s, recent, builtIn });
  const c = screen(content, false, true);
  if (JSON.stringify(c) === JSON.stringify(builtIn)) throw new Error(REPEAT);
  await prove(rules, manifest, await start(c), { proof: maker.info.proof, moves, thorough: true });
  return c;
}

/** A Monday, so weekly instances fit. */
export const CHECK_DAY = '2027-01-04';

const cacheFile = resolve('node_modules/.cache/zolvery/makers.json');

/**
 * Writes every generator that passes to `dist/makers`. One that fails is left
 * out and reported. This runs even when other checks are skipped, so the
 * output is the same.
 */
export async function buildMakers(
  dist: string,
  games: { slug: string; version: string; manifest: Manifest }[],
  newChecker: () => Checker,
) {
  const to = join(dist, MAKERS_DIR);
  await rm(to, { recursive: true, force: true });
  await mkdir(to, { recursive: true });
  const before: Record<string, MakerInfo> = await readFile(cacheFile, 'utf8').then(
    JSON.parse,
    () => ({}),
  );
  const after: Record<string, MakerInfo> = {};
  const index: Record<string, MakerInfo> = {};
  let checker: Checker | null = null;
  try {
    for (const f of (await readdir(scripts)).sort()) {
      if (!/^[a-z0-9-]+\.ts$/.test(f)) continue;
      if (!optsIn(await readFile(join(scripts, f), 'utf8'))) continue;
      const slug = f.slice(0, -3);
      const file = join(to, `${slug}.mjs`);
      try {
        const g = games.find((x) => x.slug === slug);
        if (!g) throw new Error('names no game');
        const bad = requestProblem(g.manifest);
        if (bad) throw new Error(bad);
        const code = await bundleMaker(slug);
        await writeFile(file, code);
        const key = createHash('sha256').update(code).update(g.version).digest('hex');
        let info = before[key];
        if (!info) {
          checker ??= newChecker();
          const program = await readFile(join(dist, 'games', g.version, 'rules.js'), 'utf8');
          const rules = checker.rules(program, loaderOf(readData(join('games', slug))));
          const maker = await openForCheck(file);
          try {
            await tryMaker(maker, rules, g.manifest, CHECK_DAY);
            info = maker.info;
          } finally {
            await maker.close();
          }
        }
        after[key] = info;
        index[slug] = info;
      } catch (e) {
        await rm(file, { force: true });
        console.warn(`Left out the generator in scripts/puzzles/${f}: ${(e as Error).message}`);
      }
    }
  } finally {
    checker?.close();
  }
  await writeFile(join(to, MAKERS_INDEX), JSON.stringify(index));
  await mkdir(dirname(cacheFile), { recursive: true });
  await writeFile(cacheFile, JSON.stringify(after));
}

/** The day of the `i`th instance tried. */
export const dayAfter = (i: number, info: MakerInfo) =>
  addDays(CHECK_DAY, info.span === 'week' ? i * 7 : i);
