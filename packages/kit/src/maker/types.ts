// Collects the type declarations the editor's language service needs. Build time only.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

/** Virtual path to contents. */
export type TypeFiles = Record<string, string>;

const ASSETS = `
declare module '*.css';
declare module '*.txt' { const text: string; export default text; }
${['svg', 'png', 'jpg', 'webp', 'gif', 'mp3', 'wav', 'ogg']
  .map((e) => `declare module '*.${e}' { const url: string; export default url; }`)
  .join('\n')}
`;

const VITEST = `
type Fn = () => unknown;
interface Each {
  each<R extends any[] | [any]>(rows: readonly R[]): (name: string, fn: (...args: R) => unknown) => void;
  each<R extends readonly any[]>(rows: readonly R[]): (name: string, fn: (...args: [...R]) => unknown) => void;
  each<R>(rows: readonly R[]): (name: string, fn: (row: R) => unknown) => void;
}
interface Test extends Each { (name: string, fn?: Fn, timeout?: number): void; skip: Test; todo: Test; }
export const it: Test;
export const test: Test;
export const describe: Test;
export function beforeEach(fn: Fn): void;
export function afterEach(fn: Fn): void;
export function beforeAll(fn: Fn): void;
export function afterAll(fn: Fn): void;
interface Matchers<R = void> {
  not: Matchers<R>;
  resolves: Matchers<Promise<void>>;
  rejects: Matchers<Promise<void>>;
  toBe(v: unknown): R; toEqual(v: unknown): R; toStrictEqual(v: unknown): R; toMatchObject(v: object): R;
  toBeTruthy(): R; toBeFalsy(): R; toBeNull(): R; toBeUndefined(): R; toBeDefined(): R; toBeNaN(): R;
  toBeTypeOf(t: string): R; toBeInstanceOf(c: unknown): R;
  toBeGreaterThan(n: number): R; toBeGreaterThanOrEqual(n: number): R;
  toBeLessThan(n: number): R; toBeLessThanOrEqual(n: number): R; toBeCloseTo(n: number, digits?: number): R;
  toHaveLength(n: number): R; toHaveProperty(path: string | (string | number)[], v?: unknown): R;
  toContain(v: unknown): R; toContainEqual(v: unknown): R; toMatch(v: string | RegExp): R;
  toSatisfy(fn: (v: any) => boolean): R; toThrow(v?: unknown): R; toThrowError(v?: unknown): R;
}
export const expect: {
  (actual: unknown, message?: string): Matchers;
  any(c: unknown): any; anything(): any; objectContaining(o: object): any; arrayContaining(l: unknown[]): any;
  stringContaining(s: string): any; stringMatching(r: string | RegExp): any;
};
`;

export async function buildTypes(src: string): Promise<TypeFiles> {
  const ts = (await import('typescript')).default;
  const require = createRequire(join(src, 'index.ts'));
  const files: TypeFiles = {
    '/node_modules/vitest/index.d.ts': VITEST,
    '/assets.d.ts': ASSETS,
  };

  // Declarations for everything a game can import from the kit.
  const roots = ['index.ts', 'test.ts', 'runtime/index.ts'].map((f) => join(src, f));
  const program = ts.createProgram(roots, {
    declaration: true,
    emitDeclarationOnly: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    strict: true,
    skipLibCheck: true,
    types: [],
    rootDir: src,
    outDir: '/kit',
  });
  program.emit(undefined, (name, text) => {
    files[`/node_modules/zolvery/${name.replace(/^\/kit\//, '')}`] = text;
  });
  files['/node_modules/zolvery/package.json'] = JSON.stringify({
    name: 'zolvery',
    types: 'index.d.ts',
    exports: {
      '.': { types: './index.d.ts' },
      './test': { types: './test.d.ts' },
      './runtime': { types: './runtime/index.d.ts' },
    },
  });

  const lib = dirname(require.resolve('typescript'));
  const addLib = (name: string) => {
    const key = `/lib/${name}`;
    if (files[key]) return;
    const text = readFileSync(join(lib, name), 'utf8');
    files[key] = text;
    for (const m of text.matchAll(/<reference lib="([^"]+)"/g)) addLib(`lib.${m[1]}.d.ts`);
  };
  for (const l of ['es2023', 'dom', 'dom.iterable']) addLib(`lib.${l}.d.ts`);

  const types = (pkg: string, from: NodeJS.Require, names: string[]) => {
    const dir = dirname(from.resolve(`@types/${pkg}/package.json`));
    for (const n of names)
      files[`/node_modules/@types/${pkg}/${n}`] = readFileSync(join(dir, n), 'utf8');
    return createRequire(join(dir, 'package.json'));
  };
  const react = types('react', require, [
    'package.json',
    'index.d.ts',
    'global.d.ts',
    'jsx-runtime.d.ts',
  ]);
  // TypeScript misreads `./` here when files live in memory.
  const jsx = '/node_modules/@types/react/jsx-runtime.d.ts';
  files[jsx] = files[jsx].replaceAll('"./"', '"./index"');
  types('react-dom', require, ['package.json', 'index.d.ts']);
  const css = dirname(react.resolve('csstype/package.json'));
  files['/node_modules/csstype/index.d.ts'] = readFileSync(join(css, 'index.d.ts'), 'utf8');
  return files;
}

/** The design guide and API reference given to AI help. */
export function buildReference(src: string, types: TypeFiles, design: string): string {
  const api = [
    'api',
    'core',
    'play/cards',
    'play/sets',
    'play/grid',
    'play/search',
    'play/dice',
    'ui/index',
    'ui/base',
    'ui/cards',
    'ui/face',
    'ui/piles',
    'ui/turns',
    'ui/keys',
    'ui/grid',
    'ui/dice',
    'ui/table',
    'view/context',
    'realtime/index',
    'test',
  ].map((f) => {
    const text = (types[`/node_modules/zolvery/${f}.d.ts`] ?? '')
      .replace(/^(import|export type \*|export \{\}).*\n/gm, '')
      .replace(/: import\("react"\)\.JSX\.Element/g, '')
      .replace(/^(?:\/\*\*[^/]*\*\/\n)?(?:export )?declare function Piece[\s\S]*?;\n/m, '')
      .replace(/^export declare const (cx|vars).*\n/gm, '')
      .replace(/^export declare function Face[\s\S]*?;\n/m, '')
      .replace(/^export declare const (Match|Run)Context.*\n/m, '')
      .replace(/\/\*\*[^/]*\*\/\nexport declare function RunStatus[\s\S]*?;\n/, '')
      .replace(/^export type \{ RunPhase \};\n/m, () => {
        const run = types['/node_modules/zolvery/realtime/run.d.ts'] ?? '';
        return run.match(/\/\*\*[^/]*\*\/\nexport type RunPhase.*\n/)?.[0] ?? '';
      });
    return `// ${f === 'test' ? "from 'zolvery/test'" : "from 'zolvery'"}\n${text.trim()}`;
  });
  const tokens = readFileSync(join(src, 'ui/tokens.css'), 'utf8').match(/--z-[\w-]+:[^;]+;/g) ?? [];
  // The tables restate the tokens above and the app's own styling.
  const guide = design
    .replace(/^---[\s\S]*?\n---\n/, '')
    .replace(/```yaml[\s\S]*?```\n/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return [
    '# API reference',
    api.join('\n\n'),
    `// from 'vitest'\n${types['/node_modules/vitest/index.d.ts'].trim()}`,
    '# Game CSS tokens',
    tokens.join(' '),
    '# DESIGN.md',
    guide,
  ].join('\n\n');
}
