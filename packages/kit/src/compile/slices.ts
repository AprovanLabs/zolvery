// Cuts kit modules into the declarations that belong together, so a build
// parses only the declarations it reaches. For tests, whose bytes may change.
import { definedAs, type KitModules } from './modules';
import { loadParser, type Parts, type Source, splitParts } from './parts';

/** A name another module exports: `[file, name]`. */
type Ref = [file: string, name: string];

interface Slice {
  /** Declarations, each with its place in the file. */
  code: [at: number, code: string][];
  /** Other slices of the same file it uses. */
  inner: number[];
  /** What it takes from other files, as `[local, file, name]`. */
  outer: [local: string, file: string, name: string][];
}

/** One kit module cut into slices. */
export interface Sliced {
  slices: Slice[];
  /** For each name it declares and exports, the slice and the declared name. */
  exports: Record<string, [slice: number, local: string]>;
  /** Slices that always come along. */
  always?: number[];
  /** Files loaded for their side effects. */
  bare?: string[];
}

const fileOf = (spec: string) => spec.slice(2);

/**
 * Cuts every module of `kit`. Imports then lead straight to the file that
 * defines each name. `optional` maps an import of one file to the word a
 * game's code must mention for a build to carry it. Returns `kit` as it was
 * when some module can't be read this way.
 */
export function sliceKit(
  kit: KitModules,
  from: string,
  optional: Record<string, Record<string, string>> = {},
): KitModules {
  const ts = loadParser(from);
  const read = new Map<string, Parts>();
  for (const [file, text] of Object.entries(kit.files)) {
    const parts = splitParts(ts, text, true);
    if (!parts) return kit;
    read.set(file, parts);
  }

  const follow = ({ spec, name }: Source, seen: Set<string>): Ref | null =>
    spec.startsWith('./') ? find(fileOf(spec), name, seen) : null;
  function find(file: string, name: string, seen = new Set<string>()): Ref | null {
    const parts = read.get(file);
    const key = `${file} ${name}`;
    if (!parts || seen.has(key)) return null;
    seen.add(key);
    const e = parts.exports.get(name);
    if (typeof e === 'string') return [file, name];
    if (e) return follow(e, seen);
    if (name === 'default') return null;
    for (const spec of parts.stars) {
      const found = follow({ spec, name }, seen);
      if (found) return found;
    }
    return null;
  }

  const slices: Record<string, Sliced> = {};
  for (const [file, parts] of read) {
    const out: Sliced = { slices: [], exports: {} };
    for (const p of parts.parts) {
      const outer: Slice['outer'] = [];
      for (const [local, src] of p.outer) {
        const to = follow(src, new Set());
        if (!to) return kit;
        outer.push([local, ...to]);
      }
      if (!p.names.length) out.always = [...(out.always ?? []), out.slices.length];
      out.slices.push({
        code: p.pieces,
        inner: [...new Set(p.inner.map((n) => parts.owner.get(n)!))],
        outer,
      });
    }
    for (const [name, e] of parts.exports)
      if (typeof e === 'string') out.exports[name] = [parts.owner.get(e)!, e];
    if (parts.bare.length) out.bare = parts.bare.map(fileOf);
    slices[file] = out;
  }

  const exports: KitModules['exports'] = {};
  const renamed: Record<string, Record<string, string>> = {};
  for (const [spec, table] of Object.entries(kit.exports)) {
    exports[spec] = {};
    for (const [name, file] of Object.entries(table)) {
      const to = find(file, name);
      if (!to) return kit;
      exports[spec][name] = to[0];
      if (to[1] !== name) renamed[spec] = { ...renamed[spec], [name]: to[1] };
    }
  }
  return { files: {}, exports, slices, renamed, optional };
}

/**
 * The modules a build needs for `names`, each holding only the declarations
 * those names reach. `mentioned` says whether the game's code holds a word.
 */
export function sliceFor(
  kit: KitModules,
  names: Set<string>,
  mentioned: () => Set<string>,
): Record<string, string> {
  const all = kit.slices;
  if (!all) return kit.files;
  const kept = new Map<string, { slices: Set<number>; exports: Set<string> }>();
  let words: Set<string> | undefined;
  const wordFor = (file: string, local: string) => {
    const o = kit.optional;
    return o && Object.hasOwn(o, file) && Object.hasOwn(o[file], local) ? o[file][local] : null;
  };
  const wanted = (file: string, local: string) => {
    const word = wordFor(file, local);
    if (word === null) return true;
    words ??= mentioned();
    return words.has(word);
  };
  const open = (file: string) => {
    let k = kept.get(file);
    if (!k) {
      k = { slices: new Set(), exports: new Set() };
      kept.set(file, k);
      for (const i of all[file].always ?? []) take(file, i);
      for (const dep of all[file].bare ?? []) open(dep);
    }
    return k;
  };
  const take = (file: string, i: number) => {
    const k = open(file);
    if (k.slices.has(i)) return;
    k.slices.add(i);
    const s = all[file].slices[i];
    for (const j of s.inner) take(file, j);
    for (const [local, dep, name] of s.outer) if (wanted(file, local)) reach(dep, name);
  };
  const reach = (file: string, name: string) => {
    open(file).exports.add(name);
    take(file, all[file].exports[name][0]);
  };
  for (const [spec, table] of Object.entries(kit.exports))
    for (const [name, file] of Object.entries(table))
      if (names.has(name)) reach(file, definedAs(kit, spec, name));

  const alias = (name: string, as: string) => (name === as ? name : `${name} as ${as}`);
  const files: Record<string, string> = {};
  for (const [file, k] of kept) {
    const { slices, exports, bare = [] } = all[file];
    const list = [...k.slices].map((i) => slices[i]);
    const outer = new Map<string, Ref>();
    for (const s of list) for (const [local, dep, name] of s.outer) outer.set(local, [dep, name]);
    const by = new Map<string, string[]>();
    const lines = bare.map((dep) => `import "./${dep}";`);
    for (const [local, [dep, name]] of outer) {
      if (wanted(file, local)) by.set(dep, [...(by.get(dep) ?? []), alias(name, local)]);
      else {
        const why = JSON.stringify(`Write "${wordFor(file, local)}" out in the test to use it`);
        lines.push(`function ${local}() { throw new Error(${why}); }`);
      }
    }
    for (const [dep, l] of by) lines.push(`import { ${l.join(', ')} } from "./${dep}";`);
    const code = list.flatMap((s) => s.code).sort((a, b) => a[0] - b[0]);
    for (const [, c] of code) lines.push(c);
    lines.push(`export { ${[...k.exports].map((n) => alias(exports[n][1], n)).join(', ')} };`);
    files[file] = lines.join('\n');
  }
  return files;
}
