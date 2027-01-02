// Turns a game's source folder into a rules program and a view bundle.
// It reads only the files it is given.
import { createRequire } from 'node:module';
import { posix, resolve } from 'node:path';
import type { Loader, Message, Plugin } from 'esbuild';
import type { Problem } from '../platform/editor';
import { looksRealtime } from '../realtime/scan';
import { CONSOLE } from '../runtime/debug';
import type { DataFiles } from '../runtime/rules';
import {
  markMini,
  markWidget,
  SUMMARY_LIMITS,
  splitSummary,
  withSummary,
} from '../runtime/summary';
import { artAddresses, artFiles, artNames } from './art';
import {
  buildFrameKit,
  type FrameKit,
  type FrameUse,
  markedFacade,
  readMarks,
  spoilsMarks,
} from './frame';
import { facade, importedNames, type KitModules, mentionedNames, splitKit } from './modules';
import { sliceFor, sliceKit } from './slices';
import { namedClasses } from './styles';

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
  /** Modules behind `zolvery` in rules: `defineGame`, `refuse`, `createGuest`, and helpers. */
  guest: KitModules;
  /** `guest` as one module, as earlier compilers built it. Only `earlierRules` sets it. */
  whole?: string;
  /** For each view module, the names that exist only in views. */
  viewExports: Record<string, string[]>;
  /** Script and styles game frames carry. `frameKit` joins what one game uses. */
  frame: FrameKit;
  /**
   * Modules that run a game's tests in the sandbox. They hold their own copy
   * of `guest`, so tests carry one copy of the code it shares.
   */
  harness?: KitModules;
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
  /** What the view takes from the kit. Absent when that can't be told, so it takes it all. */
  uses?: FrameUse;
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
const MINIS = ['mini.ts', 'mini.js'];
/** Kit modules only mini views use. Rules never see them, so editing them keeps rules digests. */
const MINI_KIT = 'mini/';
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
const TEST_IMPORTS: Record<string, string> = {
  vitest: 'maker/harness/index.ts',
  'zolvery/test': 'maker/harness/play.ts',
  'zolvery/runtime': 'runtime/index.ts',
};
const GUEST = 'runtime/guest.ts';
/**
 * Code behind methods of a test match that few tests call. A test build
 * carries it only when the game's code mentions the method.
 */
const OPTIONAL = { 'test.js': { runMini: 'mini', runWidget: 'widget' } };
const isCode = (loader: Loader | undefined) =>
  loader === 'ts' || loader === 'tsx' || loader === 'js' || loader === 'jsx';

const miniOf = (files: GameSource) =>
  MINIS.find((f) => Object.hasOwn(files, f) && textOf(files[f]).includes('defineMini'));

/** Whether a summary's source also defines a widget. */
const definesWidget = (body: unknown) => typeof body === 'string' && body.includes('defineWidget');

/** What a build carries of the pictures in `art/`. Rules carry nothing. */
function artFor(files: GameSource, target: Target, mini?: string) {
  if (target !== 'view' && !(target === 'summary' && mini)) return '';
  let art: ReturnType<typeof artFiles>;
  try {
    art = artFiles(files);
  } catch (e) {
    return problem((e as Error).message);
  }
  const names = artNames(art);
  if (!names.length) return '';
  return JSON.stringify(target === 'view' ? artAddresses(art) : names);
}

function entryCode(
  entry: string,
  target: Target,
  realtime: boolean,
  keys: readonly string[],
  widget = false,
  mini?: string,
  art = '',
  make = 'createGuest',
) {
  if (target === 'summary' && mini) {
    const own = `import mini from "./${mini}";`;
    // The mini view learns only the names of the pictures in `art/`.
    const made = (a: string, b: string, n: number) =>
      art
        ? `createMini(mini, ${a}, ${b}, ${art})`
        : `createMini(${['mini', a, b].slice(0, n).join(', ')})`;
    if (mini === entry)
      return `${CONSOLE}${own} import { createMini } from "zolvery"; globalThis.__sum = ${made('null', 'undefined', 1)};`;
    return widget
      ? `${CONSOLE}${own} import summary, { widget } from "./${entry}"; import { createMini, createWidget } from "zolvery"; globalThis.__sum = ${made('summary', 'createWidget(summary, widget)', 3)};`
      : `${CONSOLE}${own} import summary from "./${entry}"; import { createMini } from "zolvery"; globalThis.__sum = ${made('summary', 'undefined', 2)};`;
  }
  if (target === 'view' && art) {
    const head = `import { keepArt, withMatch } from "zolvery/view"; keepArt(${art});`;
    return realtime
      ? `import View, { game } from "./${entry}"; ${head} export default withMatch(View, game);`
      : `import View from "./${entry}"; ${head} export default withMatch(View);`;
  }
  const guest = keys.length ? `${make}(game, ${JSON.stringify(keys)})` : `${make}(game)`;
  if (target === 'test')
    return `import { runTests } from "vitest"; import "./${entry}"; globalThis.__run = runTests;`;
  if (target === 'summary' && widget)
    return `${CONSOLE}import summary, { widget } from "./${entry}"; import { createWidget } from "zolvery"; globalThis.__sum = createWidget(summary, widget);`;
  if (target === 'summary')
    return `${CONSOLE}import summary from "./${entry}"; import { createSummary } from "zolvery"; globalThis.__sum = createSummary(summary);`;
  if (realtime)
    return target === 'rules'
      ? `${CONSOLE}import "zolvery/fixed"; import { game } from "./${entry}"; import { ${make} } from "zolvery"; globalThis.__run = ${guest};`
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
  names: Set<string> | null,
  mini?: string,
  sliced?: Record<string, string>,
): Plugin {
  const loaders = target === 'view' ? { ...CODE, ...ASSETS } : CODE;
  const modules = target === 'test' ? kit.harness! : kit.guest;
  // The test runner sets up its stand-in for Promise when it loads.
  const sideEffects = target === 'test';
  return {
    name: 'zolvery',
    setup(b) {
      b.onResolve({ filter: /.*/ }, (a) => {
        if (a.kind === 'entry-point') return { path: 'entry', namespace: 'entry' };
        const spec = a.path;
        if ((a.namespace === 'module' || a.namespace === 'kit') && spec.startsWith('./'))
          return { path: spec.slice(2), namespace: 'module', sideEffects };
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
          return { path: spec, namespace: 'kit' };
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
        if (target === 'view')
          return names && spec === 'zolvery'
            ? { path: spec, namespace: 'kit', sideEffects: false }
            : { path: spec, external: true };
        return { path: spec, namespace: 'kit', sideEffects: false };
      });
      b.onLoad({ filter: /.*/, namespace: 'entry' }, () => ({
        loader: 'js',
        contents: entryCode(
          entry,
          target,
          realtime,
          keys,
          definesWidget(files[entry]),
          mini,
          artFor(files, target, mini),
          realtime && target === 'rules' && kit.whole === undefined && declaresSquad(files)
            ? 'createSquadGuest'
            : 'createGuest',
        ),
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
      b.onLoad({ filter: /.*/, namespace: 'module' }, (a) => ({
        loader: 'js',
        contents: (sliced ?? modules.files)[a.path],
      }));
      b.onLoad({ filter: /.*/, namespace: 'kit' }, (a) => {
        if (target === 'view') return { loader: 'js', contents: markedFacade(kit.frame, names!) };
        const only = kit.viewExports[a.path] ?? [];
        if (kit.whole !== undefined && a.path === 'zolvery')
          return { loader: 'js', contents: `${kit.whole}\n${stub(only, a.path)}` };
        if (!Object.hasOwn(modules.exports, a.path))
          return {
            loader: 'js',
            contents: `${stub(only, a.path)}\nexport default /* @__PURE__ */ __no("default");`,
          };
        const used = only.filter((n) => names!.has(n));
        return {
          loader: 'js',
          contents: `${facade(modules, a.path, names!)}\n${used.length ? stub(used, a.path) : 'export {};'}`,
        };
      });
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
        loader: 'js',
        contents: 'export default "";',
      }));
      b.onLoad({ filter: /.*/, namespace: 'game' }, (a) => {
        const loader = loaders[posix.extname(a.path)];
        return {
          contents: target === 'view' && isCode(loader) ? markPure(files[a.path]) : files[a.path],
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

const textOf = (body: string | Uint8Array) =>
  typeof body === 'string' ? body : new TextDecoder().decode(body);

/** The source of a game's code files, without `skip`. */
const codeOf = (files: GameSource, skip?: string) =>
  Object.entries(files)
    .filter(([path]) => path !== skip && isCode(CODE[posix.extname(path)]))
    .map(([, body]) => textOf(body));

/** Whether a game may declare a `squad`. Others keep the plain engine and their digests. */
const declaresSquad = (files: GameSource) => codeOf(files).some((c) => /\bsquad\b/.test(c));

/** Adds the names the entry itself imports. */
function withEntry(names: Set<string>, target: Target) {
  // A test's entry imports only the runner, and tests keep what their kit modules do on load.
  if (target === 'test') return names.add('runTests');
  for (const n of [
    'createGuest',
    'createSquadGuest',
    'createSummary',
    'createWidget',
    'createMini',
    'fixMath',
  ])
    names.add(n);
  return names;
}

/**
 * Builds with the kit names `code` imports, then with every name it mentions
 * when the first reading missed one. `attempt` returns null for a miss.
 */
async function narrowed<T>(
  code: string[],
  specs: string[],
  attempt: (names: Set<string>, wide: boolean) => Promise<T | null>,
): Promise<T | null> {
  const names = importedNames(code, specs);
  const out = names && (await attempt(names, false));
  return out ?? attempt(mentionedNames(code), true);
}

const missed = (e: unknown) =>
  e instanceof CompileError && e.problems.some((p) => /No matching export/.test(p.message));

interface Bundle {
  js: string;
  css: string;
  uses?: FrameUse;
}

async function bundle(
  files: GameSource,
  entry: string,
  target: Target,
  kit: KitBuild,
  realtime = false,
  data: DataFiles = {},
  mini?: string,
): Promise<Bundle> {
  const using = (names: Set<string> | null, sliced?: Record<string, string>) =>
    bundleWith(files, entry, target, kit, realtime, data, names, mini, sliced);
  if (kit.whole !== undefined) return using(target === 'view' ? null : new Set());
  // The names a mini view mentions must not reorder the kit modules in the rules.
  const code = codeOf(files, target === 'rules' ? miniOf(files) : undefined);
  if (target === 'view') {
    if (spoilsMarks(code)) return using(null);
    const found = await narrowed<Bundle>(code, ['zolvery'], async (names, wide) => {
      // Whatever can't be read for certain gets the whole kit.
      const unsure = () => (wide ? using(null) : null);
      let out: Bundle;
      try {
        out = await using(names);
      } catch (e) {
        if (!missed(e)) throw e;
        return unsure();
      }
      const read = readMarks(out.js);
      if (read === 'more') return unsure();
      if (!read) return using(null);
      const texts = [read.view, out.css, ...Object.values(data)];
      for (const [path, body] of Object.entries(files)) {
        const ext = posix.extname(path);
        if (ext in CODE || ext === '.css') texts.push(textOf(body));
      }
      const classes = namedClasses(texts);
      return {
        js: read.view,
        css: out.css,
        uses: { names: read.names, classes: classes && [...classes].sort() },
      };
    });
    return found!;
  }
  const modules = target === 'test' ? kit.harness! : kit.guest;
  const table = modules.exports;
  const specs = Object.keys(table);
  const hidden = (n: string) => target === 'rules' && !!table.zolvery?.[n]?.startsWith(MINI_KIT);
  // However a game reaches the kit, it gets at most the names its code mentions.
  const out = await narrowed(code, specs, async (names, wide) => {
    const offered = withEntry(names, target);
    for (const n of offered) if (hidden(n)) offered.delete(n);
    try {
      const sliced = modules.slices && sliceFor(modules, offered, () => mentionedNames(code));
      return await using(offered, sliced);
    } catch (e) {
      // Reading imports from the source only saves memory, so a miss costs a second build.
      if (!wide && missed(e)) return null;
      const name =
        missed(e) &&
        /No matching export in "[^"]*" for import "([^"]+)"/.exec((e as Error).message)?.[1];
      if (name && hidden(name)) problem(`Rules can't use "${name}". Only mini.ts can.`);
      throw e;
    }
  });
  return out!;
}

async function bundleWith(
  files: GameSource,
  entry: string,
  target: Target,
  kit: KitBuild,
  realtime: boolean,
  data: DataFiles,
  names: Set<string> | null,
  mini?: string,
  sliced?: Record<string, string>,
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
      plugins: [
        plugin(
          files,
          entry,
          target,
          kit,
          realtime,
          Object.keys(data).sort(),
          data,
          names,
          mini,
          sliced,
        ),
      ],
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

  const mini = miniOf(files);
  // The manifest is unknown until compiling ends, so the source decides.
  const hinted = Object.entries(files).some(
    ([path, f]) => path !== mini && typeof f === 'string' && f.includes('realtime'),
  );
  let rules = hinted ? await bundle(files, entry, 'rules', kit, true, data) : null;
  if (rules && looksRealtime(rules.js)) {
    const view = await bundle(files, entry, 'view', kit, true, data);
    return {
      rules: `${rules.js};globalThis.__run;`,
      view: `(function(Math){\n${view.js}\n})(require("zolvery/view").fixedMath);`,
      css: view.css,
      realtime: true,
      ...(view.uses ? { uses: view.uses } : {}),
    };
  }
  const view = await bundle(files, entry, 'view', kit, false, data);
  rules = await bundle(files, entry, 'rules', kit, false, data);
  let program = `${rules.js};globalThis.__run;`;
  // Only a file that defines a summary is one, so older games keep theirs as it was.
  const side = SUMMARIES.find((f) => Object.hasOwn(files, f));
  const body = side && files[side];
  const summary = side && typeof body === 'string' && body.includes('defineSummary') ? side : null;
  const from = summary ?? mini;
  if (from) {
    const { js } = await bundle(files, from, 'summary', kit, false, data, mini);
    if (js.length > SUMMARY_LIMITS.program)
      throw new CompileError([
        {
          file: mini ?? from,
          message: `This ${mini ? 'mini view' : 'summary'} pulls in too much code. Import only what it needs.`,
        },
      ]);
    const done = `${js};globalThis.__sum;`;
    const marked = summary && definesWidget(body) ? markWidget(done) : done;
    program = withSummary(program, mini ? markMini(marked, !summary) : marked);
  }
  return {
    rules: program,
    view: view.js,
    css: view.css,
    ...(view.uses ? { uses: view.uses } : {}),
  };
}

const ESM = {
  bundle: true,
  write: false,
  format: 'esm',
  target: 'es2022',
  jsx: 'automatic',
  packages: 'external',
  logLevel: 'silent',
} as const;

/**
 * Returns a function that compiles a game's rules as compilers did when the
 * kit was one module, so matches begun on that output can carry over.
 * `realtime` says whether `compileGame` built the game for real-time play.
 */
export async function earlierRules(dir: string, kit: KitBuild) {
  const { build } = await esbuild();
  const out = await build({
    ...ESM,
    entryPoints: [posix.join(dir, GUEST)],
  });
  const old = { ...kit, whole: out.outputFiles[0].text };
  return async (files: GameSource, realtime: boolean, data: DataFiles = {}) => {
    const entry = ENTRIES.find((e) => Object.hasOwn(files, e)) ?? problem('Add a game.tsx file');
    const rules = await bundle(files, entry, 'rules', old, realtime, data);
    return `${rules.js};globalThis.__run;`;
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
  const esm = (file: string) =>
    build({ ...ESM, entryPoints: [posix.join(dir, file)], metafile: true });
  const exportsOf = (r: Awaited<ReturnType<typeof esm>>) =>
    Object.values(r.metafile.outputs)[0].exports;
  const parts = { target: 'es2022', jsx: 'automatic', minifySyntax: true } as const;
  const guest = await splitKit(build, dir, { zolvery: GUEST }, parts);
  const all = await esm('index.ts');
  const have = new Set(Object.keys(guest.exports.zolvery));
  const viewExports: KitBuild['viewExports'] = {
    zolvery: exportsOf(all).filter((n) => !have.has(n)),
  };
  const require = createRequire(posix.join(dir, 'index.ts'));
  for (const name of VIEW_IMPORTS.filter((n) => n.startsWith('react'))) {
    viewExports[name] = Object.keys(require(name)).filter((k) => /^[A-Za-z]\w*$/.test(k));
  }
  const browser = {
    minify: true,
    target: 'es2022',
    charset: 'ascii',
    jsx: 'automatic',
    legalComments: 'none',
    define: { 'process.env.NODE_ENV': '"production"' },
  } as const;
  const probe = await build({
    ...browser,
    entryPoints: [posix.join(dir, 'view/probe.ts')],
    bundle: true,
    write: false,
    format: 'iife',
    logLevel: 'silent',
  });
  const seed = resolve(dir, 'maker/harness/seed.ts');
  const harness = sliceKit(
    await splitKit(
      build,
      dir,
      { ...TEST_IMPORTS, zolvery: GUEST },
      { ...parts, supported: { 'async-await': false } },
      (path, spec) => (spec.endsWith('/seed') ? seed : path),
    ),
    resolve(dir, 'index.ts'),
    OPTIONAL,
  );
  const css = await build({
    stdin: {
      contents:
        '@import "./ui/tokens.css"; @import "./ui/kit.css"; @import "./ui/pieces.css"; @import "./ui/bidding.css"; @import "./ui/abilities.css"; @import "./ui/sheet.css"; @import "./ui/mahjong.css"; @import "./ui/council.css"; @import "./ui/course.css"; @import "./ui/aim.css"; @import "./ui/playfield.css"; @import "./ui/map.css"; @import "./ui/territory.css"; @import "./ui/party.css"; @import "./ui/drawing.css"; @import "./ui/submissions.css"; @import "./ui/battle.css"; @import "./ui/crossword.css"; @import "./ui/rerolls.css"; @import "./ui/blocks.css"; @import "./ui/chess.css"; @import "./ui/bouts.css";',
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
    guest,
    viewExports,
    frame: await buildFrameKit(build, dir, browser, css.outputFiles[0].text),
    probe: probe.outputFiles[0].text,
    harness,
  };
}

export * from './art';
export * from './data';
export { type FrameKit, type FrameUse, frameKit } from './frame';
export * from './pack';
