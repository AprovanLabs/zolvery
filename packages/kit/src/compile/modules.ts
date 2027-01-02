// Keeps the kit as separate modules, so a compile parses only the ones a game imports.
import { readFile } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';
import type { BuildOptions } from 'esbuild';
import type { Sliced } from './slices';

/** Prebuilt kit code, one ES module per source file. */
export interface KitModules {
  /** Modules by name. Each imports others as `./name`. */
  files: Record<string, string>;
  /** For each module games may import, the file behind each exported name. */
  exports: Record<string, Record<string, string>>;
  /** Modules cut into declarations, in place of `files`. See `sliceKit`. */
  slices?: Record<string, Sliced>;
  /** For each module games may import, the name a file gives what is exported under another. */
  renamed?: Record<string, Record<string, string>>;
  /** For each file, imports a build carries only when the game's code mentions a word. */
  optional?: Record<string, Record<string, string>>;
}

/** `KitModules` whose files hold only their own code. See `splitKit`. */
export interface LinkedKit extends KitModules {
  /** For each file, the file behind every name it exports or passes on. */
  tables: Record<string, Record<string, string>>;
}

const REEXPORT = /^export\s*(\*|\{([^}]*)\})\s*from\s*['"]([^'"]+)['"]/gm;
const COMMENT = /\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;
const WORD = /[A-Za-z_$][\w$]*/g;

type Swap = (path: string, spec: string) => string;

/**
 * Builds every file under `entries` on its own. `entries` maps the names games
 * import to files in `dir`. `swap` may replace a file an import names.
 * With `linked`, files leave out what they re-export and packages stay external.
 */
export function splitKit(
  build: typeof import('esbuild').build,
  dir: string,
  entries: Record<string, string>,
  options: BuildOptions,
  swap?: Swap,
): Promise<KitModules>;
export function splitKit(
  build: typeof import('esbuild').build,
  dir: string,
  entries: Record<string, string>,
  options: BuildOptions,
  swap: Swap | undefined,
  linked: true,
): Promise<LinkedKit>;
export async function splitKit(
  build: typeof import('esbuild').build,
  dir: string,
  entries: Record<string, string>,
  options: BuildOptions,
  swap: Swap = (p) => p,
  linked = false,
): Promise<KitModules | LinkedKit> {
  const root = resolve(dir);
  const common = {
    ...options,
    bundle: true,
    write: false,
    format: 'esm',
    metafile: true,
    absWorkingDir: root,
    logLevel: 'silent',
  } as const;
  const nameOf = (path: string) =>
    `${relative(root, path)
      .split(sep)
      .join('/')
      .replace(/\.\w+$/, '')}.js`;
  const whole = await build({
    ...common,
    entryPoints: Object.fromEntries(
      Object.entries(entries).map(([, file], i) => [`e${i}`, resolve(root, file)]),
    ),
    outdir: 'out',
    plugins: [
      {
        name: 'swap',
        setup(b) {
          b.onResolve({ filter: /^\./ }, (a) => {
            const path = resolve(a.resolveDir, a.path);
            const to = swap(path, a.path);
            return to === path ? null : { path: to };
          });
        },
      },
    ],
  });

  interface Part {
    text: string;
    exports: string[];
    /** Re-exports that keep a name. `names` is null for `export *`. */
    passes: { from: string; names: string[] | null }[];
  }
  const parts = new Map<string, Part>();
  await Promise.all(
    Object.entries(whole.metafile.inputs).map(async ([input, { imports }]) => {
      const path = resolve(root, input);
      const deps = new Map(
        imports.filter((i) => !i.external).map((i) => [i.original, resolve(root, i.path)]),
      );
      const text = await readFile(path, 'utf8');
      const one = await build({
        ...common,
        entryPoints: [path],
        plugins: [
          {
            name: 'alone',
            setup(b) {
              if (linked)
                b.onLoad({ filter: /.*/ }, () => ({
                  contents: text.replace(REEXPORT, ''),
                  loader: path.endsWith('x') ? 'tsx' : 'ts',
                }));
              b.onResolve({ filter: /.*/ }, (a) => {
                if (a.kind === 'entry-point') return null;
                if (linked && !a.path.startsWith('.')) return { path: a.path, external: true };
                const dep = deps.get(a.path);
                if (!dep) return { errors: [{ text: `Can't split "${a.path}" in ${input}` }] };
                return { path: `./${nameOf(dep)}`, external: true };
              });
            },
          },
        ],
      });
      const source = text.replace(COMMENT, '');
      // A file with code of its own may shadow what `export *` brings.
      const barrel = !source.replace(REEXPORT, '').replace(/export\s+type[^;]*;|[;\s]/g, '');
      const passes: Part['passes'] = [];
      for (const [, , list, spec] of source.matchAll(REEXPORT)) {
        const from = deps.get(spec);
        if (!from) continue;
        if (list !== undefined)
          passes.push({
            from,
            names: list
              .split(',')
              .map((n) => n.trim())
              .filter((n) => !linked || !n.startsWith('type ')),
          });
        else if (barrel || linked) passes.push({ from, names: null });
      }
      parts.set(path, {
        text: one.outputFiles[0].text,
        exports: Object.values(one.metafile.outputs)[0].exports,
        passes,
      });
    }),
  );

  /** For each name a file exports, the file that defines it. */
  const tables = new Map<string, Map<string, string>>();
  const tableOf = (path: string) => {
    const known = tables.get(path);
    if (known) return known;
    const part = parts.get(path)!;
    const table = new Map(part.exports.map((n) => [n, path]));
    tables.set(path, table);
    for (const { from, names } of part.passes)
      for (const [n, at] of tableOf(from)) {
        if (names ? names.includes(n) && (linked || table.has(n)) : !table.has(n)) table.set(n, at);
      }
    return table;
  };

  const exports: KitModules['exports'] = {};
  Object.entries(entries).forEach(([spec, file], i) => {
    const out = whole.metafile.outputs[`out/e${i}.js`];
    const table = tableOf(resolve(root, file));
    exports[spec] = Object.fromEntries(
      out.exports.map((n) => [n, nameOf(table.get(n) ?? resolve(root, file))]),
    );
  });

  const files = Object.fromEntries(
    [...parts]
      .map(([path, part]) => [nameOf(path), part.text])
      .sort(([x], [y]) => (x < y ? -1 : 1)),
  );
  if (!linked) return { files, exports };
  const each = Object.fromEntries(
    [...parts.keys()].map((path) => [
      nameOf(path),
      Object.fromEntries([...tableOf(path)].map(([n, at]) => [n, nameOf(at)])),
    ]),
  );
  return { files, exports, tables: each };
}

/**
 * The names `code` imports from `specs`, or null when some use can't be read
 * this way, such as `import * as kit` or `require()`.
 */
export function importedNames(code: string[], specs: string[]): Set<string> | null {
  const names = new Set<string>();
  const quoted = new RegExp(`(['"\`])(${specs.join('|')})\\1`, 'g');
  for (const text of code) {
    // An escaped specifier would hide from the search below.
    if (/(?:from|import|require)\s*\(?\s*['"`][^'"`\n]*\\/.test(text)) return null;
    for (const m of text.matchAll(quoted)) {
      const near = text.slice(Math.max(0, m.index - 40), m.index);
      if (/\bimport\s*$/.test(near)) continue;
      const close = /\}\s*from\s*$/.exec(near);
      if (!close || m[1] === '`') return null;
      const end = m.index - near.length + close.index;
      const open = text.lastIndexOf('{', end);
      const clause = text.slice(open + 1, end);
      if (open < 0 || /[}\\]/.test(clause)) return null;
      for (const w of clause.match(WORD) ?? []) names.add(w);
    }
  }
  return names;
}

const ESCAPE =
  /\\(?:u\{([0-9a-fA-F]{1,6})\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|\r?\n|([A-Za-z_$]))/g;

/** Reads escaped characters, as in `\u0067rid`, back into letters. */
function unescaped(text: string) {
  return text.replace(ESCAPE, (all, long, four, two, plain) => {
    const hex = long ?? four ?? two;
    if (hex === undefined) return plain ?? '';
    const c = Number.parseInt(hex, 16);
    return c < 128 ? String.fromCharCode(c) : all;
  });
}

/**
 * Every word `code` holds, for when `importedNames` can't read its imports.
 * A kit name reached as `kit.grid`, `kit['grid']`, or `const { grid } = kit`
 * is among them, and the whole kit never has to fit in one bundle.
 */
export function mentionedNames(code: string[]): Set<string> {
  const names = new Set<string>();
  for (const text of code) {
    for (const w of text.match(WORD) ?? []) names.add(w);
    if (text.includes('\\')) for (const w of unescaped(text).match(WORD) ?? []) names.add(w);
  }
  return names;
}

/** The name under which its file exports `name` of `spec`. */
export function definedAs(kit: KitModules, spec: string, name: string) {
  const renamed = kit.renamed?.[spec];
  return renamed && Object.hasOwn(renamed, name) ? renamed[name] : name;
}

/** An ES module that re-exports `names` of `spec`. */
export function facade(kit: KitModules, spec: string, names: Set<string>): string {
  const byFile = new Map<string, string[]>();
  for (const [name, file] of Object.entries(kit.exports[spec] ?? {})) {
    if (!names.has(name)) continue;
    const own = definedAs(kit, spec, name);
    const item = own === name ? name : `${own} as ${name}`;
    const list = byFile.get(file);
    if (list) list.push(item);
    else byFile.set(file, [item]);
  }
  return [...byFile]
    .map(([file, list]) => `export { ${list.join(', ')} } from "./${file}";`)
    .join('\n');
}
