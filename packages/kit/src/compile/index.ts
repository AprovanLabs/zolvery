// Turns a game's source folder into a rules program and a view bundle.
// It reads only the files it is given.
import { createRequire } from 'node:module';
import { posix } from 'node:path';
import { build, type Loader, type Message, type Plugin } from 'esbuild';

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
}

export interface CompiledGame {
  /** A program for the rules sandbox. */
  rules: string;
  /** A CommonJS body whose default export is the wrapped view. */
  view: string;
  css: string;
}

/** Modules the frame runtime provides to a view. */
export const VIEW_IMPORTS = ['react', 'react/jsx-runtime', 'react-dom', 'zolvery', 'zolvery/view'];

export interface Problem {
  message: string;
  file?: string;
  line?: number;
  column?: number;
}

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

const MAX_SOURCE = 2 * 1024 * 1024;
const ENTRIES = ['game.tsx', 'game.ts', 'game.jsx', 'game.js'];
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

function plugin(files: GameSource, entry: string, target: 'rules' | 'view', kit: KitBuild): Plugin {
  const loaders = target === 'rules' ? CODE : { ...CODE, ...ASSETS };
  return {
    name: 'zolvery',
    setup(b) {
      b.onResolve({ filter: /.*/ }, (a) => {
        if (a.kind === 'entry-point') return { path: 'entry', namespace: 'entry' };
        const spec = a.path;
        if (spec.startsWith('./') || spec.startsWith('../')) {
          const dir = a.namespace === 'entry' ? '.' : posix.dirname(a.importer);
          const path = find(files, posix.normalize(posix.join(dir, spec)));
          if (!path) return { errors: [{ text: `Can't find "${spec}"` }] };
          const ext = posix.extname(path);
          if (target === 'rules' && ext in ASSETS) return { path: 'asset', namespace: 'stub' };
          if (!(ext in loaders))
            return { errors: [{ text: `"${spec}" is not a supported file type` }] };
          return { path, namespace: 'game', sideEffects: ext === '.css' };
        }
        if (!VIEW_IMPORTS.includes(spec) || (spec === 'zolvery/view' && a.namespace !== 'entry')) {
          return {
            errors: [
              {
                text: `Can't import "${spec}". Games may import react, zolvery, and their own files.`,
              },
            ],
          };
        }
        if (target === 'view') return { path: spec, external: true };
        return { path: spec, namespace: 'kit', sideEffects: false };
      });
      b.onLoad({ filter: /.*/, namespace: 'entry' }, () => ({
        loader: 'js',
        contents:
          target === 'rules'
            ? `import { game } from "./${entry}"; import { createGuest } from "zolvery"; globalThis.__run = createGuest(game);`
            : `import View from "./${entry}"; import { withMatch } from "zolvery/view"; export default withMatch(View);`,
      }));
      b.onLoad({ filter: /.*/, namespace: 'kit' }, (a) => {
        const stubs = stub(kit.viewExports[a.path] ?? [], a.path);
        return {
          loader: 'js',
          contents:
            a.path === 'zolvery'
              ? `${kit.guest}\n${stubs}`
              : `${stubs}\nexport default /* @__PURE__ */ __no("default");`,
        };
      });
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
        loader: 'js',
        contents: 'export default "";',
      }));
      b.onLoad({ filter: /.*/, namespace: 'game' }, (a) => ({
        contents: files[a.path],
        loader: loaders[posix.extname(a.path)],
      }));
    },
  };
}

const toProblem = (m: Message): Problem => ({
  message: m.text,
  ...(m.location?.file.startsWith('game:')
    ? { file: m.location.file.slice(5), line: m.location.line, column: m.location.column }
    : {}),
});

async function bundle(files: GameSource, entry: string, target: 'rules' | 'view', kit: KitBuild) {
  try {
    const out = await build({
      entryPoints: ['entry'],
      bundle: true,
      write: false,
      outdir: 'out',
      logLevel: 'silent',
      jsx: 'automatic',
      target: 'es2022',
      charset: 'ascii',
      legalComments: 'none',
      supported: { 'dynamic-import': false, 'import-meta': false },
      plugins: [plugin(files, entry, target, kit)],
      ...(target === 'rules'
        ? { format: 'iife', platform: 'neutral', minifySyntax: true, treeShaking: true }
        : { format: 'cjs', platform: 'browser', minify: true }),
    });
    const text = (ext: string) => out.outputFiles.find((f) => f.path.endsWith(ext))?.text ?? '';
    return { js: text('.js'), css: text('.css') };
  } catch (e) {
    const errors = (e as { errors?: Message[] }).errors;
    if (errors) throw new CompileError(errors.map(toProblem));
    throw e;
  }
}

export async function compileGame(files: GameSource, kit: KitBuild): Promise<CompiledGame> {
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
  if (size > MAX_SOURCE) problem('This game is larger than 2 MB');
  const entry = ENTRIES.find((e) => Object.hasOwn(files, e)) ?? problem('Add a game.tsx file');

  const view = await bundle(files, entry, 'view', kit);
  const rules = await bundle(files, entry, 'rules', kit);
  return {
    rules: `${rules.js};globalThis.__run;`,
    view: view.js,
    css: view.css,
  };
}

/**
 * Prebuilds the kit for `compileGame`. `dir` is the kit's `src` folder.
 * Run at build time and store the result beside the server.
 */
export async function buildKit(dir: string): Promise<KitBuild> {
  const esm = (file: string) =>
    build({
      entryPoints: [posix.join(dir, file)],
      bundle: true,
      write: false,
      format: 'esm',
      target: 'es2022',
      jsx: 'automatic',
      packages: 'external',
      metafile: true,
      logLevel: 'silent',
    });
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
  const runtime = await build({
    entryPoints: [posix.join(dir, 'view/runtime.ts')],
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
  const css = await build({
    stdin: {
      contents: '@import "./ui/tokens.css"; @import "./ui/kit.css";',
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
  };
}

export * from './pack';
