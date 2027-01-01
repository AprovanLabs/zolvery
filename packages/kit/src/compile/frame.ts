// Keeps the frame runtime as prebuilt pieces, so a compile only joins the
// pieces a game's view uses.
import { basename, resolve } from 'node:path';
import type { BuildOptions } from 'esbuild';
import type * as TS from 'typescript';
import { splitKit } from './modules';
import { loadParser, type Parts, type Source, splitParts } from './parts';
import { joinStyles, madeClasses, type StyleRule, splitStyles } from './styles';

interface Piece {
  /** A function that takes the loader and returns the piece's exports. */
  code: string;
  /** Pieces this one loads. */
  needs: number[];
  /** Kit classes this piece may put on an element. */
  classes?: string[];
}

/** The prebuilt runtime and styles of game frames. */
export interface FrameKit {
  /** The piece that starts the frame. Every frame carries it. */
  start: number;
  pieces: Piece[];
  /** The piece behind each name of `zolvery`. */
  exports: Record<string, number>;
  styles: StyleRule[];
}

const RUNTIME = 'view/runtime.ts';
const NAME = /^[A-Za-z_$][\w$]*$/;

/** Code that loads as one. `uses` maps the names it reads to what they are. */
interface Node {
  code: string;
  uses: { local: string; from: Ref }[];
  /** The file's name, when it couldn't be split and stays whole. */
  whole?: string;
}
type Ref = { node: number; name: string } | { pkg: string; name: string };

/** Prebuilds the frame runtime from the kit's `src` folder. `css` is its minified styles. */
export async function buildFrameKit(
  build: typeof import('esbuild').build,
  dir: string,
  options: BuildOptions,
  css: string,
): Promise<FrameKit> {
  const root = resolve(dir);
  const common = { ...options, bundle: true, write: false, logLevel: 'silent' } as const;
  const kit = await splitKit(
    build,
    root,
    { zolvery: 'index.ts', runtime: RUNTIME },
    { ...options, minify: false, packages: 'external' },
    undefined,
    true,
  );
  const ts = loadParser(resolve(root, 'index.ts'));
  const nodes: Node[] = [];
  const split = new Map<string, { parts: Parts; first: number } | { whole: number }>();
  for (const [file, text] of Object.entries(kit.files)) {
    const parts = splitParts(ts, text);
    if (parts) {
      split.set(file, { parts, first: nodes.length });
      for (const p of parts.parts) nodes.push({ code: p.code, uses: [] });
    } else {
      split.set(file, { whole: nodes.length });
      nodes.push({ code: text, uses: [], whole: file });
    }
  }

  const fileOf = (spec: string, file: string) => {
    const dep = spec.slice(2);
    if (!spec.startsWith('./') || !split.has(dep))
      throw new Error(`Can't link "${spec}" in ${file}`);
    return dep;
  };
  const find = (file: string, name: string): Ref => {
    const at = kit.tables[file][name];
    const s = at && split.get(at);
    if (!s) throw new Error(`Can't find "${name}" of ${file}`);
    if ('whole' in s) return { node: s.whole, name };
    const e = s.parts.exports.get(name);
    if (e === undefined) throw new Error(`Can't find "${name}" of ${at}`);
    return typeof e === 'string'
      ? { node: s.first + s.parts.owner.get(e)!, name: e }
      : follow(at, e);
  };
  const follow = (file: string, { spec, name }: Source): Ref =>
    spec.startsWith('.') ? find(fileOf(spec, file), name) : { pkg: spec, name };

  for (const [file, s] of split) {
    if ('whole' in s) {
      const node = nodes[s.whole];
      for (const [, spec] of node.code.matchAll(IMPORT)) {
        if (!spec.startsWith('.')) node.uses.push({ local: '', from: { pkg: spec, name: '' } });
        else
          for (const n of Object.keys(kit.tables[fileOf(spec, file)]))
            node.uses.push({ local: '', from: find(fileOf(spec, file), n) });
      }
      continue;
    }
    s.parts.parts.forEach((p, i) => {
      nodes[s.first + i].uses = [
        ...p.inner.map((local) => ({
          local,
          from: { node: s.first + s.parts.owner.get(local)!, name: local },
        })),
        ...p.outer.map(([local, src]) => ({ local, from: follow(file, src) })),
      ];
    });
  }

  const packages = [
    ...new Set(nodes.flatMap((n) => n.uses.flatMap((u) => ('pkg' in u.from ? [u.from.pkg] : [])))),
  ].sort();

  const startRef = find(kit.exports.runtime.install, 'install');
  const refs = Object.keys(kit.exports.zolvery)
    .sort()
    .map((name) => {
      if (!NAME.test(name) || name === 'default' || name === 'install' || name.startsWith('$$'))
        throw new Error(`Can't link the export "${name}"`);
      return [name, find(kit.exports.zolvery[name], name)] as const;
    });
  const nodeOf = (r: Ref) => {
    if ('pkg' in r) throw new Error(`Can't pass on "${r.name}" of ${r.pkg}`);
    return r.node;
  };

  // Group 0 holds what every frame needs. Other code is grouped by who needs it.
  const reach = (from: number, skip = new Set<number>()) => {
    const seen = new Set<number>();
    const todo = [from];
    while (todo.length) {
      const n = todo.pop()!;
      if (seen.has(n) || skip.has(n)) continue;
      seen.add(n);
      for (const u of nodes[n].uses) if ('node' in u.from) todo.push(u.from.node);
    }
    return seen;
  };
  const base = reach(nodeOf(startRef));
  const roots = [...new Set(refs.map(([, r]) => nodeOf(r)))].filter((n) => !base.has(n));
  const users = new Map<number, number[]>();
  roots.forEach((r, i) => {
    for (const n of reach(r, base)) {
      const list = users.get(n);
      if (list) list.push(i);
      else users.set(n, [i]);
    }
  });
  const group = new Map<number, number>();
  const groups: number[][] = [[...base].sort((a, b) => a - b)];
  for (const n of base) group.set(n, 0);
  const byKey = new Map<string, number>();
  for (const n of [...users.keys()].sort((a, b) => a - b)) {
    const key = users.get(n)!.join();
    let g = byKey.get(key);
    if (g === undefined) {
      g = groups.push([]) - 1;
      byKey.set(key, g);
    }
    groups[g].push(n);
    group.set(n, g);
  }

  // Each group exports the names frames read and short names other groups read.
  const first = packages.length + 1;
  const given = groups.map(() => [] as { node: number; name: string; as: string }[]);
  const crossed = new Map<string, string>();
  const exports: Record<string, number> = {};
  const offer = (as: string, r: Ref) => {
    const node = nodeOf(r);
    const g = group.get(node)!;
    given[g].push({ node, name: r.name, as });
    return first + g;
  };
  const start = offer('install', startRef);
  for (const [name, r] of refs) exports[name] = offer(name, r);

  const needs = groups.map(() => new Set<number>());
  const inside = new Map<number, Set<string>>();
  const keep = (node: number, name: string) =>
    inside.set(node, (inside.get(node) ?? new Set()).add(name));
  // One module per group gathers what it takes from outside, so each name is taken once.
  const taken = groups.map(() => new Map<string, string>());
  const take = (g: number, spec: string, name: string) => {
    const key = `${spec} ${name}`;
    let as = taken[g].get(key);
    if (!as) {
      as = `t${taken[g].size}`;
      taken[g].set(key, as);
    }
    return { spec: `o:${g}`, name: as };
  };
  const link = (g: number, { node, name }: { node: number; name: string }) => {
    const h = group.get(node)!;
    if (h === g) {
      keep(node, name);
      return { spec: `n:${node}`, name };
    }
    needs[g].add(first + h);
    const key = `${node}:${name}`;
    let as = crossed.get(key);
    if (!as) {
      as = `$$${given[h].length.toString(36)}`;
      crossed.set(key, as);
      given[h].push({ node, name, as });
    }
    return take(g, `g:${first + h}`, as);
  };
  const code = new Map<string, string>();
  const list = (items: Iterable<string>) => `{${[...items].join(',')}}`;
  const push = <K, V>(map: Map<K, V[]>, k: K, v: V) => {
    const l = map.get(k);
    if (l) l.push(v);
    else map.set(k, [v]);
  };
  groups.forEach((members, g) => {
    for (const n of members) {
      const node = nodes[n];
      for (const { from } of node.uses)
        if ('pkg' in from) needs[g].add(packages.indexOf(from.pkg) + 1);
      if (node.whole) {
        const file = node.whole;
        const text = node.code.replace(IMPORT, (all, spec: string) => {
          if (!spec.startsWith('.')) return all;
          const dep = fileOf(spec, file);
          const key = `w:${g}:${dep}`;
          const lines = Object.keys(kit.tables[dep]).map((name) => {
            const r = find(dep, name);
            const to = link(g, { node: nodeOf(r), name: r.name });
            return `export {${to.name} as ${name}} from "${to.spec}";`;
          });
          code.set(key, `export {};\n${lines.join('\n')}`);
          return all.replace(`"${spec}"`, `"${key}"`);
        });
        code.set(`n:${n}`, text);
        continue;
      }
      const by = new Map<string, string[]>();
      for (const { local, from } of node.uses) {
        const to = 'pkg' in from ? take(g, from.pkg, from.name) : link(g, from);
        push(by, to.spec, `${to.name} as ${local}`);
      }
      const head = [...by].map(([spec, l]) => `import ${list(l)} from "${spec}";`);
      code.set(`n:${n}`, `${head.join('\n')}\n${node.code}`);
    }
  });
  const entries: Record<string, string> = {};
  given.forEach((names, g) => {
    const by = new Map<number, string[]>();
    for (const { node, name, as } of names) {
      keep(node, name);
      push(by, node, `${name} as ${as}`);
    }
    entries[`g${g}`] = `e:${g}`;
    code.set(`e:${g}`, [...by].map(([n, l]) => `export ${list(l)} from "n:${n}";`).join('\n'));
  });
  taken.forEach((names, g) => {
    code.set(
      `o:${g}`,
      [...names]
        .map(([key, as]) => {
          const [spec, name] = key.split(' ');
          return `export {${name} as ${as}} from "${spec}";`;
        })
        .join('\n'),
    );
  });
  for (const [n, names] of inside)
    if (!nodes[n].whole) code.set(`n:${n}`, `${code.get(`n:${n}`)}\nexport ${list(names)};`);

  const built = await build({
    ...common,
    minify: true,
    format: 'esm',
    entryPoints: entries,
    outdir: 'out',
    absWorkingDir: root,
    plugins: [
      {
        name: 'parts',
        setup(b) {
          b.onResolve({ filter: /.*/ }, (a) =>
            /^[nowe]:/.test(a.path)
              ? { path: a.path, namespace: 'part', sideEffects: false }
              : { path: a.path, external: true },
          );
          b.onLoad({ filter: /.*/, namespace: 'part' }, (a) => ({
            contents: code.get(a.path)!,
            loader: 'js',
          }));
        },
      },
    ],
  });

  // Piece 0 holds every package, React above all. Each package then has a number of its own.
  const shared = await build({
    ...common,
    format: 'cjs',
    stdin: {
      resolveDir: root,
      contents: `module.exports = [${packages.map((p) => `require("${p}")`).join(',')}];`,
    },
  });
  const pieces: Piece[] = [
    {
      code: `()=>{var module={exports:{}};${shared.outputFiles[0].text}\nreturn module.exports}`,
      needs: [],
    },
    ...packages.map((_, i) => ({ code: `(r)=>r(0)[${i}]`, needs: [0] })),
  ];
  const outs = new Map(built.outputFiles.map((f) => [basename(f.path), f.text]));
  groups.forEach((_, g) => {
    const made = wrap(ts, outs.get(`g${g}.js`)!, (spec) =>
      spec.startsWith('g:') ? Number(spec.slice(2)) : packages.indexOf(spec) + 1,
    );
    const classes = madeClasses(made);
    pieces.push({
      code: made,
      needs: [...needs[g]].sort((a, b) => a - b),
      ...(classes.length ? { classes } : {}),
    });
  });
  return { start, pieces, exports, styles: splitStyles(css) };
}

const IMPORT = /^import\s+(?:[^'";]*?\s+from\s+)?"([^"]+)";/gm;

/** Turns an ES module into a function of the loader. */
function wrap(ts: typeof TS, text: string, idOf: (spec: string) => number) {
  const file = ts.createSourceFile('p.js', text, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  const field = (key: string, local: string) => (key === local ? key : `${key}:${local}`);
  let load = '$_';
  while (text.includes(load)) load += '_';
  const head: string[] = [];
  const named = new Map<number, string[]>();
  let body = '';
  let tail = '';
  let at = 0;
  for (const s of file.statements) {
    if (!ts.isImportDeclaration(s) && !ts.isExportDeclaration(s)) {
      const mods = ts.canHaveModifiers(s) ? ts.getModifiers(s) : undefined;
      if (mods?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword))
        throw new Error("Can't link the exports of a kit piece");
      continue;
    }
    body += text.slice(at, s.getStart(file));
    at = s.end;
    if (ts.isExportDeclaration(s)) {
      if (s.moduleSpecifier || !s.exportClause || !ts.isNamedExports(s.exportClause))
        throw new Error("Can't link the exports of a kit piece");
      tail = s.exportClause.elements
        .map((e) => field(e.name.text, (e.propertyName ?? e.name).text))
        .join(',');
      continue;
    }
    const spec = (s.moduleSpecifier as TS.StringLiteral).text;
    const id = idOf(spec);
    if (id < 1) throw new Error(`Can't link "${spec}"`);
    const c = s.importClause;
    if (c?.name) head.push(`${c.name.text}=${load}(${id})`);
    const b = c?.namedBindings;
    if (b && ts.isNamespaceImport(b)) head.push(`${b.name.text}=${load}(${id})`);
    else if (b)
      for (const e of b.elements)
        named.set(id, [
          ...(named.get(id) ?? []),
          field((e.propertyName ?? e.name).text, e.name.text),
        ]);
  }
  for (const [id, l] of named) head.push(`{${l.join(',')}}=${load}(${id})`);
  const pre = head.length ? `const ${head.join(',')};` : '';
  return `(${load})=>{${pre}${body}${text.slice(at).trim()}\nreturn{${tail}}}`;
}

/** What a compiled view takes from the kit. */
export interface FrameUse {
  /** Names of `zolvery` the view reads. */
  names: string[];
  /** Kit classes the game's own files name, or null when unknown. */
  classes: string[] | null;
}

/** The runtime script and styles for a frame. Without `use` they hold the whole kit. */
export function frameKit(kit: FrameKit, use?: FrameUse | null) {
  const names = use ? use.names : Object.keys(kit.exports);
  const kept = new Set<number>();
  const add = (i: number) => {
    if (kept.has(i)) return;
    kept.add(i);
    for (const n of kit.pieces[i].needs) add(n);
  };
  add(kit.start);
  const by = new Map<number, string[]>();
  for (const name of names) {
    if (!Object.hasOwn(kit.exports, name)) continue;
    const i = kit.exports[name];
    add(i);
    const list = by.get(i);
    if (list) list.push(name);
    else by.set(i, [name]);
  }
  const order = [...kept].sort((a, b) => a - b);
  // The loader sits in a scope of its own, so its names hide nothing from the pieces.
  const runtime =
    `"use strict";((m,x)=>{const c={},r=i=>c[i]||(c[i]=m[i](r)),` +
    'k=Object.defineProperty({},"__esModule",{value:!0});' +
    'for(const i in x){const e=r(i);for(const n of x[i].split(" "))k[n]=e[n]}' +
    `r(${kit.start}).install(k)})({${order.map((i) => `${i}:${kit.pieces[i].code}`).join(',')}},` +
    `{${[...by].map(([i, list]) => `${i}:"${list.join(' ')}"`).join(',')}});`;
  let classes: Set<string> | null = null;
  if (use?.classes) {
    classes = new Set(use.classes);
    for (const i of order) for (const c of kit.pieces[i].classes ?? []) classes.add(c);
  }
  return { runtime, css: joinStyles(kit.styles, classes) };
}

// Stands for any kit name outside the ones offered, and for the whole module.
const REST = '__rest';
const MARK = '$zolveryKit';
const MARKED = /\$zolveryKit\("([\w$]+)"\)/g;
const STRAY =
  /(?<![\w$.])require\((?!"(?:react|react\/jsx-runtime|react-dom|zolvery\/view)"\))|__patchwork/;

/**
 * An ES module that offers `names` of `zolvery` and marks each one a build
 * keeps. See `readMarks`.
 */
export function markedFacade(kit: FrameKit, names: Set<string>) {
  const rest: string[] = [REST];
  const lines: string[] = [];
  for (const name of Object.keys(kit.exports)) {
    if (names.has(name)) lines.push(`export const ${name}=/* @__PURE__ */${MARK}("${name}");`);
    else rest.push(name);
  }
  lines.push(`const ${REST}0=/* @__PURE__ */${MARK}("${REST}");`);
  lines.push(`export{${rest.map((n) => `${REST}0 as ${n}`).join(',')}};`);
  return lines.join('\n');
}

/**
 * Reads the marks in a built view. Returns the view without them and the
 * names it reads, `'more'` when it reads names that weren't offered or the
 * whole module, or null when it may reach the kit some other way.
 */
export function readMarks(view: string): { view: string; names: string[] } | 'more' | null {
  if (STRAY.test(view)) return null;
  const names = new Set<string>();
  const code = view.replace(MARKED, (_, name: string) => {
    names.add(name);
    return `${MARK}.${name}`;
  });
  if (names.has(REST)) return 'more';
  if (view.split(MARK).length - 1 !== (view.match(MARKED)?.length ?? 0)) return null;
  if (!names.size) return { view, names: [] };
  return { view: `var ${MARK}=require("zolvery");${code}`, names: [...names].sort() };
}

/** Whether a game's own code may reach the kit past its imports or spoil the marks. */
export const spoilsMarks = (code: string[]) => code.some((c) => c.includes(MARK) || LOOSE.test(c));

// `require` used as a value or with a computed name. esbuild follows plain calls.
const LOOSE =
  /(?<![\w$.])require\s*(?:\((?!\s*(['"])[^'"\\\n]*\1\s*\))|[)\],;}.[]|\?\.)|[=(,:?&|]\s*require(?![\w$]|\s*\()|__patchwork/;
