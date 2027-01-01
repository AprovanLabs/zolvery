// Turns a game's source folder into a rules program and a view bundle.
// It reads only the files it is given.
import { createRequire } from 'node:module';
import { basename, posix } from 'node:path';
import type { Loader, Message, Plugin } from 'esbuild';
import type { Problem } from '../platform/editor';
import { looksRealtime } from '../realtime/scan';
import { CONSOLE } from '../runtime/debug';
import type { DataFiles } from '../runtime/rules';
import { SUMMARY_LIMITS, splitSummary, withSummary } from '../runtime/summary';

// esbuild is loaded on the first compile, so an idle server doesn't carry it.
const esbuild = async (): Promise<typeof import('esbuild')> => {
  const m: any = await import('esbuild');
  return m.default ?? m;
};

// esbuild leaves builds in flight unsettled when it is stopped.
const running = new Set<(e: Error) => void>();

/** Ends esbuild's helper process and fails builds in flight. The next compile starts it again. */
export async function stopCompiler(): Promise<void> {
  const { stop } = await esbuild();
  void stop();
  for (const fail of running) fail(new Error('The compiler was stopped'));
  running.clear();
}

/** A game folder: relative path to contents. */
export type GameSource = Record<string, string | Uint8Array>;

/** Prebuilt kit code the compiler needs. Made once by `buildKit`. */
export interface KitBuild {
  /** ES module exporting `defineGame`, `refuse`, and `createGuest`. */
  guest: string;
  /** For each view module, the names that exist only in views. */
  viewExports: Record<string, string[]>;
  /** Script and styles every game frame carries. */
  runtime: string;
  css: string;
  /**
   * ES modules that run a game's tests in the sandbox, by file name. `guest.js`
   * stands in for `guest`, so tests carry one copy of the code it shares.
   */
  harness?: Record<string, string>;
  /** Script that measures a rendered game in scan frames. */
  probe?: string;
}

export interface CompiledGame {
  /** A program for the rules sandbox. */
  rules: string;
  /** A CommonJS body whose default export is the wrapped view. */
  view: string;
  css: string;
  /** True when built for real-time play: fixed `Math` and rules in the view. */
  realtime?: boolean;
}

/** Modules the frame runtime provides to a view. */
export const VIEW_IMPORTS = ['react', 'react/jsx-runtime', 'react-dom', 'zolvery', 'zolvery/view'];

export type { Problem };

export class CompileError extends Error {
  readonly problems: Problem[];
  constructor(problems: Problem[]) {
    super(
      problems.map((p) => (p.file ? `${p.file}:${p.line}: ${p.message}` : p.message)).join('\n'),
    );
    this.name = 'CompileError';
    this.problems = problems;
  }
}

const CODE: Record<string, Loader> = {
  '.ts': 'ts',
  '.tsx': 'tsx',
  '.js': 'js',
  '.jsx': 'jsx',
  '.json': 'json',
  '.txt': 'text',
};
const ASSETS: Record<string, Loader> = {
  '.css': 'css',
  '.svg': 'dataurl',
  '.png': 'dataurl',
  '.jpg': 'dataurl',
  '.webp': 'dataurl',
  '.gif': 'dataurl',
  '.mp3': 'dataurl',
  '.wav': 'dataurl',
  '.ogg': 'dataurl',
};

/**
 * Largest game. Each compiled bundle, the rules and the view with its styles,
 * has its own limit, since the sandbox parses the rules on every call.
 */
export const GAME_SIZE = { source: 1024 * 1024, bundle: 384 * 1024 } as const;
const ENTRIES = ['game.tsx', 'game.ts', 'game.jsx', 'game.js'];
const SUMMARIES = ['summary.ts', 'summary.js'];
const TRY = ['', '.ts', '.tsx', '.js', '.jsx', '.json', '/index.ts', '/index.tsx', '/index.js'];

const problem = (message: string): never => {
  throw new CompileError([{ message }]);
};

function find(files: GameSource, path: string): string | undefined {
  return TRY.map((ext) => path + ext).find((p) => Object.hasOwn(files, p));
}

const stub = (names: string[], from: string) =>
  `function __no(n) { return function () { throw new Error(n + " from ${from} can't be used in rules"); }; }\n` +
  names.map((n) => `export const ${n} = /* @__PURE__ */ __no(${JSON.stringify(n)});`).join('\n');

type Target = 'rules' | 'summary' | 'view' | 'test';
const TEST_IMPORTS: Record<string, 'vitest' | 'test' | 'runtime'> = {
  vitest: 'vitest',
  'zolvery/test': 'test',
  'zolvery/runtime': 'runtime',
};

function entryCode(entry: string, target: Target, realtime: boolean, keys: readonly string[]) {
  const guest = keys.length ? `createGuest(game, ${JSON.stringify(keys)})` : 'createGuest(game)';
  if (target === 'test')
    return `import { runTests } from "vitest"; import "./${entry}"; globalThis.__run = runTests;`;
  if (target === 'summary')
    return `${CONSOLE}import summary from "./${entry}"; import { createSummary } from "zolvery"; globalThis.__sum = createSummary(summary);`;
  if (realtime)
    return target === 'rules'
      ? `${CONSOLE}import "zolvery/fixed"; import { game } from "./${entry}"; import { createGuest } from "zolvery"; globalThis.__run = ${guest};`
      : `import View, { game } from "./${entry}"; import { withMatch } from "zolvery/view"; export default withMatch(View, game);`;
  return target === 'rules'
    ? `${CONSOLE}import { game } from "./${entry}"; import { createGuest } from "zolvery"; globalThis.__run = ${guest};`
    : `import View from "./${entry}"; import { withMatch } from "zolvery/view"; export default withMatch(View);`;
}

// Marks the rules as free of side effects, so esbuild drops them and the data
// only they use from a view that never reads them. This saves bytes only.
const RULES_DECL = /^((?:export\s+)?const\s+[\w$]+\s*(?::[^=\n]*)?=\s*)(defineGame\s*[(<])/gm;
const markPure = (code: string | Uint8Array) =>
  typeof code === 'string' ? code.replace(RULES_DECL, '$1/* @__PURE__ */ $2') : code;

function plugin(
  files: GameSource,
  entry: string,
  target: Target,
  kit: KitBuild,
  realtime: boolean,
  keys: readonly string[],
  data: DataFiles,
): Plugin {
  const loaders = target === 'view' ? { ...CODE, ...ASSETS } : CODE;
  return {
    name: 'zolvery',
    setup(b) {
      b.onResolve({ filter: /.*/ }, (a) => {
        if (a.kind === 'entry-point') return { path: 'entry', namespace: 'entry' };
        const spec = a.path;
        if ((a.namespace === 'harness' || a.namespace === 'kit') && spec.startsWith('./'))
          return { path: spec.slice(2), namespace: 'harness' };
        if (spec === 'zolvery/fixed' && a.namespace === 'entry')
          return { path: spec, namespace: 'fixed' };
        if (spec.startsWith('./') || spec.startsWith('../')) {
          const dir = a.namespace === 'entry' ? '.' : posix.dirname(a.importer);
          const full = posix.normalize(posix.join(dir, spec));
          const path = find(files, full);
          const kept = /^data\/(.+)\.json$/.exec(full)?.[1];
          if (!path && kept !== undefined && Object.hasOwn(data, kept)) {
            if (target === 'test') return { path: kept, namespace: 'data' };
            return {
              errors: [
                {
                  text: `"${spec}" is a data file. Load it with the game's \`data\` or with useData().`,
                },
              ],
            };
          }
          if (!path) return { errors: [{ text: `Can't find "${spec}"` }] };
          const ext = posix.extname(path);
          if (target !== 'view' && ext in ASSETS) return { path: 'asset', namespace: 'stub' };
          if (!(ext in loaders))
            return { errors: [{ text: `"${spec}" is not a supported file type` }] };
          return { path, namespace: 'game', sideEffects: ext === '.css' || target === 'test' };
        }
        if (target === 'test' && Object.hasOwn(TEST_IMPORTS, spec))
          return { path: `${TEST_IMPORTS[spec]}.js`, namespace: 'harness' };
        if (!VIEW_IMPORTS.includes(spec) || (spec === 'zolvery/view' && a.namespace !== 'entry')) {
          const allowed =
            target === 'test'
              ? 'vitest, zolvery, zolvery/test, zolvery/runtime,'
              : 'react, zolvery,';
          return {
            errors: [
              {
                text: `Can't import "${spec}". ${target === 'test' ? 'Tests' : 'Games'} may import ${allowed} and their own files.`,
              },
            ],
          };
        }
        if (target === 'view') return { path: spec, external: true };
        return { path: spec, namespace: 'kit', sideEffects: false };
      });
      b.onLoad({ filter: /.*/, namespace: 'entry' }, () => ({
        loader: 'js',
        contents: entryCode(entry, target, realtime, keys),
      }));
      b.onLoad({ filter: /.*/, namespace: 'data' }, (a) => ({
        loader: 'json',
        contents: data[a.path],
      }));
      // Runs before the game's own modules.
      b.onLoad({ filter: /.*/, namespace: 'fixed' }, () => ({
        loader: 'js',
        contents: 'import { fixMath } from "zolvery"; fixMath();',
      }));
      b.onLoad({ filter: /.*/, namespace: 'harness' }, (a) => ({
        loader: 'js',
        contents: kit.harness![a.path],
      }));
      b.onLoad({ filter: /.*/, namespace: 'kit' }, (a) => {
        const stubs = stub(kit.viewExports[a.path] ?? [], a.path);
        return {
          loader: 'js',
          contents:
            a.path === 'zolvery'
              ? `${target === 'test' ? kit.harness!['guest.js'] : kit.guest}\n${stubs}`
              : `${stubs}\nexport default /* @__PURE__ */ __no("default");`,
        };
      });
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
        loader: 'js',
        contents: 'export default "";',
      }));
      b.onLoad({ filter: /.*/, namespace: 'game' }, (a) => {
        const loader = loaders[posix.extname(a.path)];
        const code = loader === 'ts' || loader === 'tsx' || loader === 'js' || loader === 'jsx';
        return {
          contents: target === 'view' && code ? markPure(files[a.path]) : files[a.path],
          loader,
        };
      });
    },
  };
}

const toProblem = (m: Message): Problem => ({
  message: m.text,
  ...(m.location?.file.startsWith('game:')
    ? { file: m.location.file.slice(5), line: m.location.line, column: m.location.column }
    : {}),
});

async function bundle(
  files: GameSource,
  entry: string,
  target: Target,
  kit: KitBuild,
  realtime = false,
  data: DataFiles = {},
) {
  const { build, stop } = await esbuild();
  // esbuild keeps much of what a build used, so a lone build gets a fresh process.
  if (running.size === 0) void stop();
  let fail!: (e: Error) => void;
  const stopped = new Promise<never>((_, no) => (fail = no));
  running.add(fail);
  try {
    const built = build({
      entryPoints: ['entry'],
      bundle: true,
      write: false,
      outdir: 'out',
      logLevel: 'silent',
      jsx: 'automatic',
      target: 'es2022',
      charset: 'ascii',
      legalComments: 'none',
      supported: {
        'dynamic-import': false,
        'import-meta': false,
        // `**` becomes Math.pow, which real-time games get a fixed version of.
        ...(realtime ? { 'exponent-operator': false } : {}),
        // The sandbox has no promises, so tests get generators and a stand-in.
        ...(target === 'test' ? { 'async-await': false, 'for-await': false } : {}),
      },
      plugins: [plugin(files, entry, target, kit, realtime, Object.keys(data).sort(), data)],
      ...(target === 'view'
        ? { format: 'cjs', platform: 'browser', minify: true }
        : { format: 'iife', platform: 'neutral', minifySyntax: true, treeShaking: true }),
    });
    const out = await Promise.race([built, stopped]);
    const text = (ext: string) => out.outputFiles.find((f) => f.path.endsWith(ext))?.text ?? '';
    return { js: text('.js'), css: text('.css') };
  } catch (e) {
    const errors = (e as { errors?: Message[] }).errors;
    if (errors) throw new CompileError(errors.map(toProblem));
    throw e;
  } finally {
    running.delete(fail);
  }
}

function checkFiles(files: GameSource) {
  let size = 0;
  for (const [path, body] of Object.entries(files)) {
    if (
      path !== posix.normalize(path) ||
      path.startsWith('/') ||
      path.startsWith('..') ||
      path.includes('\\')
    ) {
      problem(`Invalid file path "${path}"`);
    }
    size += body.length;
  }
  if (size > GAME_SIZE.source) problem('This game is larger than 1 MB');
}

function checkSize(out: CompiledGame): CompiledGame {
  const sizes = [
    ['rules are', splitSummary(out.rules).rules.length],
    ['view is', out.view.length + out.css.length],
  ] as const;
  for (const [what, n] of sizes)
    if (n > GAME_SIZE.bundle)
      problem(
        `The built ${what} ${Math.ceil(n / 1024)} KB, over the limit of ${GAME_SIZE.bundle / 1024} KB. Move bulky data out of the code.`,
      );
  return out;
}

/** `data` holds the files kept outside the bundle. The rules learn only their keys. */
export async function compileGame(
  files: GameSource,
  kit: KitBuild,
  data: DataFiles = {},
): Promise<CompiledGame> {
  return checkSize(await compileParts(files, kit, data));
}

async function compileParts(
  files: GameSource,
  kit: KitBuild,
  data: DataFiles,
): Promise<CompiledGame> {
  checkFiles(files);
  const entry = ENTRIES.find((e) => Object.hasOwn(files, e)) ?? problem('Add a game.tsx file');

  // The manifest is unknown until compiling ends, so the source decides.
  const hinted = Object.values(files).some((f) => typeof f === 'string' && f.includes('realtime'));
  let rules = hinted ? await bundle(files, entry, 'rules', kit, true, data) : null;
  if (rules && looksRealtime(rules.js)) {
    const view = await bundle(files, entry, 'view', kit, true, data);
    return {
      rules: `${rules.js};globalThis.__run;`,
      view: `(function(Math){\n${view.js}\n})(require("zolvery/view").fixedMath);`,
      css: view.css,
      realtime: true,
    };
  }
  const view = await bundle(files, entry, 'view', kit, false, data);
  rules = await bundle(files, entry, 'rules', kit, false, data);
  let program = `${rules.js};globalThis.__run;`;
  // Only a file that defines a summary is one, so older games keep theirs as it was.
  const side = SUMMARIES.find((f) => Object.hasOwn(files, f));
  const body = side && files[side];
  if (side && typeof body === 'string' && body.includes('defineSummary')) {
    const { js } = await bundle(files, side, 'summary', kit, false, data);
    if (js.length > SUMMARY_LIMITS.program)
      throw new CompileError([
        { file: side, message: 'This summary pulls in too much code. Import only what it needs.' },
      ]);
    program = withSummary(program, `${js};globalThis.__sum;`);
  }
  return {
    rules: program,
    view: view.js,
    css: view.css,
  };
}

/** Compiles one test file into a sandbox program. See `maker/harness`. */
export async function compileTest(
  files: GameSource,
  file: string,
  kit: KitBuild,
  data: DataFiles = {},
) {
  checkFiles(files);
  if (!kit.harness) throw new Error('This kit build has no test harness');
  const out = await bundle(files, file, 'test', kit, false, data);
  return `${CONSOLE}${out.js};globalThis.__run;`;
}

/**
 * Prebuilds the kit for `compileGame`. `dir` is the kit's `src` folder.
 * Run at build time and store the result beside the server.
 */
export async function buildKit(dir: string): Promise<KitBuild> {
  const { build } = await esbuild();
  const common = {
    bundle: true,
    write: false,
    format: 'esm',
    target: 'es2022',
    jsx: 'automatic',
    packages: 'external',
    logLevel: 'silent',
  } as const;
  const esm = (file: string) =>
    build({ ...common, entryPoints: [posix.join(dir, file)], metafile: true });
  const exportsOf = (r: Awaited<ReturnType<typeof esm>>) =>
    Object.values(r.metafile.outputs)[0].exports;
  const guest = await esm('runtime/guest.ts');
  const all = await esm('index.ts');
  const have = new Set(exportsOf(guest));
  const viewExports: KitBuild['viewExports'] = {
    zolvery: exportsOf(all).filter((n) => !have.has(n)),
  };
  const require = createRequire(posix.join(dir, 'index.ts'));
  for (const name of VIEW_IMPORTS.filter((n) => n.startsWith('react'))) {
    viewExports[name] = Object.keys(require(name)).filter((k) => /^[A-Za-z]\w*$/.test(k));
  }
  const script = (file: string) =>
    build({
      entryPoints: [posix.join(dir, file)],
      bundle: true,
      write: false,
      format: 'iife',
      minify: true,
      target: 'es2022',
      charset: 'ascii',
      jsx: 'automatic',
      legalComments: 'none',
      define: { 'process.env.NODE_ENV': '"production"' },
      logLevel: 'silent',
    });
  const runtime = await script('view/runtime.ts');
  const probe = await script('view/probe.ts');
  const harness = await build({
    ...common,
    entryPoints: {
      vitest: posix.join(dir, 'maker/harness/index.ts'),
      guest: posix.join(dir, 'runtime/guest.ts'),
      test: posix.join(dir, 'maker/harness/play.ts'),
      runtime: posix.join(dir, 'runtime/index.ts'),
    },
    splitting: true,
    outdir: 'harness',
    supported: { 'async-await': false },
    minifySyntax: true,
    plugins: [
      {
        name: 'seed',
        setup(b) {
          b.onResolve({ filter: /\/seed$/ }, () => ({
            path: posix.join(dir, 'maker/harness/seed.ts'),
          }));
        },
      },
    ],
  });
  const css = await build({
    stdin: {
      contents:
        '@import "./ui/tokens.css"; @import "./ui/kit.css"; @import "./ui/pieces.css"; @import "./ui/abilities.css"; @import "./ui/sheet.css"; @import "./ui/mahjong.css"; @import "./ui/council.css"; @import "./ui/aim.css"; @import "./ui/playfield.css"; @import "./ui/map.css"; @import "./ui/party.css"; @import "./ui/drawing.css"; @import "./ui/submissions.css"; @import "./ui/battle.css";',
      resolveDir: dir,
      loader: 'css',
    },
    bundle: true,
    write: false,
    minify: true,
    loader: { '.woff2': 'dataurl' },
    logLevel: 'silent',
  });
  return {
    guest: guest.outputFiles[0].text,
    viewExports,
    runtime: runtime.outputFiles[0].text,
    css: css.outputFiles[0].text,
    probe: probe.outputFiles[0].text,
    harness: Object.fromEntries(harness.outputFiles.map((f) => [basename(f.path), f.text])),
  };
}

export * from './data';
export * from './pack';
