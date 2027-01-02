// Writes the guide and API reference given to AI help. Build time only.
import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import type TS from 'typescript';
import { inParts, inTopic, TOPICS, topicOf, topicsOfMember } from './topics';
import type { TypeFiles } from './types';

const ROOT = '/node_modules/zolvery/';

/** Type plumbing and host internals a maker never writes. */
const HIDDEN = new Set([
  'IsAny',
  'ArgsOf',
  'MoveOf',
  'MoveSender',
  'Game',
  'StateOf',
  'MovesOf',
  'ViewOf',
  'InputOf',
  'SheetGame',
  'SheetMoves',
  'StepGame',
  'StepMoves',
  'PartyRules',
  'PartyMoves',
  'Summarizer',
  // Only first-party games have data files.
  'DataContext',
  'useData',
  'gameData',
  // Only first-party games have widgets.
  'defineWidget',
  'PieceArt',
  'PieceLayer',
  'Widget',
  'WidgetBoard',
  'WidgetCell',
  'WidgetContext',
  'WidgetMove',
  'WidgetPiece',
  'WidgetView',
]);
/** Plainer spellings of types whose plumbing is hidden. */
const PLAIN: [RegExp, string][] = [
  [/MoveSender<[^;]*?>;/, '(name: string, args?: any) => Promise<Outcome>;'],
  [/MoveOf<(?:[^<>]|<[^<>]*>)*>/g, 'Move'],
  [/StateOf<G>/g, 'State'],
  [/ViewOf<G>/g, 'View'],
  [/InputOf<G>/g, 'Input'],
  [/Observation<G extends [^>]*> \? V : never>/, 'Observation<View>'],
  [/Match\['result'\]/, 'Result | null'],
  [/game: G \| Rules/, 'game: G'],
  [/BoardEntry\[\]/, 'any[]'],
  [/Omit<GroupDef, [^>]*>/, 'GroupDef'],
  [/Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'>/, 'button props'],
  [/ButtonHTMLAttributes<HTMLButtonElement>/, 'button props'],
  [/\w+\?: never;\s*/g, ''],
  [/className\?: string;?\s*/g, ''],
];
const HIDDEN_MEMBERS = new Set([
  'TestMatch.manifest',
  'TestMatch.match',
  'TestMatch.widget',
  'TestMatch.mini',
  'Observation.run',
  'Observation.hold',
  'Result.forfeit',
  'ScoreBoard.ranking',
  'GameDef.data',
  'GameDef.serverHosted',
]);
const hiddenMember = (d: Decl, member: string) => HIDDEN_MEMBERS.has(`${d.name}.${member}`);
/** Folders whose internals stay out of the reference. */
const INTERNAL = /^(runtime|mini|realtime\/(tape|run|sim|trace|rehearse|link|net|wire))\b/;

const SECTIONS: [title: string, test: (file: string) => boolean][] = [
  ['The game contract', (f) => f === 'api' || f === 'core' || f === 'summary'],
  ['View components and hooks', (f) => f.startsWith('ui/') || f.startsWith('view/')],
  ['Rules and bot helpers', (f) => f.startsWith('play/')],
  ['More helpers', () => true],
];
/** Shown first within their section. Anything new follows. */
const FIRST = [
  'api',
  'core',
  'summary',
  'ui/frame',
  'ui/index',
  'ui/base',
  'ui/pieces',
  'ui/figure',
  'ui/animal',
  'ui/grid',
  'ui/puzzle',
  'ui/table',
];

interface Decl {
  file: string;
  name: string;
  kind: 'type' | 'value';
  node: TS.Statement;
  source: TS.SourceFile;
  exported: boolean;
}
interface Mod {
  decls: Decl[];
  /** Local name to where it comes from. */
  imports: Map<string, { file: string; name: string }>;
  stars: string[];
  reexports: { file: string; name: string; as: string }[];
}

function reader(ts: typeof TS, types: TypeFiles) {
  const mods = new Map<string, Mod>();
  const find = (from: string, spec: string) => {
    const p = posix.join(posix.dirname(from), spec);
    return types[`${ROOT}${p}.d.ts`] !== undefined ? p : `${p}/index`;
  };
  const load = (file: string): Mod => {
    const known = mods.get(file);
    if (known) return known;
    const mod: Mod = { decls: [], imports: new Map(), stars: [], reexports: [] };
    mods.set(file, mod);
    const text = types[`${ROOT}${file}.d.ts`];
    if (text === undefined) return mod;
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const later: { name: string; as: string }[] = [];
    for (const node of source.statements) {
      if (ts.isImportDeclaration(node)) {
        const spec = (node.moduleSpecifier as TS.StringLiteral).text;
        const named = node.importClause?.namedBindings;
        if (!spec.startsWith('.') || !named || !ts.isNamedImports(named)) continue;
        for (const e of named.elements)
          mod.imports.set(e.name.text, {
            file: find(file, spec),
            name: (e.propertyName ?? e.name).text,
          });
      } else if (ts.isExportDeclaration(node)) {
        const spec = (node.moduleSpecifier as TS.StringLiteral | undefined)?.text;
        const to = spec?.startsWith('.') ? find(file, spec) : null;
        if (!node.exportClause) {
          if (to) mod.stars.push(to);
        } else if (ts.isNamedExports(node.exportClause)) {
          for (const e of node.exportClause.elements) {
            const name = (e.propertyName ?? e.name).text;
            if (to) mod.reexports.push({ file: to, name, as: e.name.text });
            else if (!spec) later.push({ name, as: e.name.text });
          }
        }
      } else {
        const exported = !!(
          ts.canHaveModifiers(node) &&
          ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
        );
        const add = (name: string | undefined, kind: Decl['kind']) => {
          if (name) mod.decls.push({ file, name, kind, node, source, exported });
        };
        if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node))
          add(node.name.text, 'type');
        else if (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node))
          add(node.name?.text, 'value');
        else if (ts.isVariableStatement(node))
          add(node.declarationList.declarations[0].name.getText(source), 'value');
      }
    }
    for (const l of later) {
      const from = mod.imports.get(l.name);
      if (from) mod.reexports.push({ ...from, as: l.as });
      else for (const d of mod.decls) if (d.name === l.name) d.exported = true;
    }
    return mod;
  };
  /** Every declaration a module exports, by exported name. */
  const exportsOf = (file: string, seen = new Set<string>()): Map<string, Decl[]> => {
    const out = new Map<string, Decl[]>();
    if (seen.has(file)) return out;
    seen.add(file);
    const mod = load(file);
    for (const s of mod.stars) for (const [k, v] of exportsOf(s, seen)) out.set(k, v);
    for (const r of mod.reexports) {
      const d = exportsOf(r.file, new Set(seen)).get(r.name);
      if (d) out.set(r.as, d);
    }
    for (const d of mod.decls) if (d.exported) out.set(d.name, [...(out.get(d.name) ?? []), d]);
    return out;
  };
  const resolve = (file: string, name: string): Decl[] => {
    const mod = load(file);
    const own = mod.decls.filter((d) => d.name === name && d.kind === 'type');
    if (own.length) return own;
    const from = mod.imports.get(name);
    if (!from || INTERNAL.test(from.file)) return [];
    return (exportsOf(from.file).get(from.name) ?? []).filter((d) => d.kind === 'type');
  };
  return { exportsOf, resolve };
}

/** Keeps whole sentences up to about `most` characters. */
function brief(text: string, most: number) {
  if (text.length <= most) return text;
  let at = -1;
  for (const m of text.slice(0, most + 1).matchAll(/[.!?](?= )/g)) at = m.index;
  return at > 20 ? text.slice(0, at + 1) : text;
}

const doc = (raw: string) =>
  raw
    .replace(/^\/\*\*|\*\/$/g, '')
    .split('\n')
    .map((l) => l.replace(/^\s*\* ?/, '').trim())
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Prints one declaration compactly, with each comment on one line. Members
 * that belong to another topic are left out, or with `only` are all it prints.
 */
function print(ts: typeof TS, d: Decl, only?: string): string {
  const text = d.source.text;
  const cuts: { from: number; to: number; put: string }[] = [];
  const start = d.node.getStart(d.source);
  const end = d.node.getEnd();

  const lead = (node: TS.Node) =>
    (ts.getLeadingCommentRanges(text, node.getFullStart()) ?? [])
      .map((c) => text.slice(c.pos, c.end))
      .filter((c) => c.startsWith('/**'))
      .map(doc)
      .join(' ');

  const walk = (node: TS.Node) => {
    if (ts.isPropertySignature(node) || ts.isMethodSignature(node)) {
      const member = node.name.getText(d.source);
      const owners = topicsOfMember(`${d.name}.${member}`);
      const away = only ? !owners.includes(only) : owners.length > 0;
      if (hiddenMember(d, member) || away) {
        cuts.push({ from: node.getFullStart(), to: node.getEnd(), put: '' });
        return;
      }
      const note = brief(lead(node), 90);
      cuts.push({ from: node.getFullStart(), to: node.getStart(d.source), put: '\n' });
      if (note) cuts.push({ from: node.getEnd(), to: node.getEnd(), put: ` /* ${note} */` });
    }
    if (ts.isParameter(node) && node.getFullStart() < node.getStart(d.source)) {
      const gap = text.slice(node.getFullStart(), node.getStart(d.source));
      if (gap.includes('/*'))
        cuts.push({ from: node.getFullStart(), to: node.getStart(d.source), put: ' ' });
    }
    if (
      ts.isUnionTypeNode(node) &&
      ts.isPropertySignature(node.parent) &&
      node.parent.questionToken
    ) {
      const gone = node.types.at(-1)!;
      if (gone.kind === ts.SyntaxKind.UndefinedKeyword && node.types.length > 1)
        cuts.push({ from: node.types.at(-2)!.getEnd(), to: gone.getEnd(), put: '' });
    }
    if (ts.isUnionTypeNode(node) && node.types.length > 40) {
      const all = node.types.map((t) => t.getText(d.source));
      if (all.every((t) => /^"[2-9TJQKA][CDHS]"$/.test(t))) {
        cuts.push({ from: node.getStart(d.source), to: node.getEnd(), put: 'PlayingCard' });
        return;
      }
    }
    ts.forEachChild(node, walk);
  };

  if (ts.isFunctionDeclaration(d.node)) {
    const fn = d.node;
    const only = fn.parameters.length === 1 ? fn.parameters[0] : null;
    const jsx = !!fn.type && /JSX\.Element/.test(fn.type.getText(d.source));
    if (jsx && only?.type) {
      // A component reads best as its props.
      const generic = fn.typeParameters
        ? `<${fn.typeParameters.map((t) => t.getText(d.source)).join(', ')}>`
        : '';
      cuts.push({
        from: start,
        to: only.type.getStart(d.source),
        put: `<${d.name}${generic}> `,
      });
      cuts.push({ from: only.type.getEnd(), to: end, put: '' });
      walk(only.type);
    } else {
      for (const p of fn.parameters)
        if (ts.isObjectBindingPattern(p.name))
          cuts.push({ from: p.name.getStart(d.source), to: p.name.getEnd(), put: 'options' });
      walk(fn);
    }
  } else walk(d.node);

  cuts.sort((a, b) => a.from - b.from || a.to - b.to);
  let out = '';
  let at = start;
  for (const c of cuts) {
    if (c.from < at) continue;
    out += text.slice(at, c.from) + c.put;
    at = c.to;
  }
  out += text.slice(at, end);
  out = out
    .replace(/^(export )?(declare )?/, '')
    .replace(/import\("react"\)\./g, '')
    .replace(/\s*\n\s*/g, ' ')
    .replace(/; \}/g, ' }')
    .replace(/\breadonly (?=[\w(])/g, '');
  for (const [from, to] of PLAIN) out = out.replace(from, to);
  out = out.replace(/; \}/g, ' }');
  if (only)
    return `// Also on ${d.name}:\n${out.replace(/^interface (\w+)[^{]*\{/, 'interface $1 {')}`;
  const note = brief(lead(d.node), 200);
  return `${note ? `// ${note}\n` : ''}${out}`;
}

function names(ts: typeof TS, d: Decl): Set<string> {
  const found = new Set<string>();
  const walk = (n: TS.Node) => {
    if (
      (ts.isPropertySignature(n) || ts.isMethodSignature(n)) &&
      hiddenMember(d, n.name.getText(d.source))
    )
      return;
    if (ts.isIdentifier(n)) found.add(n.text);
    ts.forEachChild(n, walk);
  };
  walk(d.node);
  return found;
}

/** The declarations a game can reach from one entry, grouped by file. */
function reachable(ts: typeof TS, types: TypeFiles, entry: string, skip = new Set<string>()) {
  const { exportsOf, resolve } = reader(ts, types);
  const chosen = new Set<Decl>();
  const take = (d: Decl) => {
    if (
      chosen.has(d) ||
      HIDDEN.has(d.name) ||
      d.file.startsWith('mini/') ||
      skip.has(`${d.file}:${d.name}`)
    )
      return;
    chosen.add(d);
    for (const n of names(ts, d)) for (const t of resolve(d.file, n)) take(t);
  };
  for (const list of exportsOf(entry).values()) for (const d of list) take(d);
  const files = new Map<string, Decl[]>();
  const rank = (f: string) => (FIRST.includes(f) ? FIRST.indexOf(f) : FIRST.length);
  const sorted = [...chosen].sort(
    (a, b) =>
      rank(a.file) - rank(b.file) || a.file.localeCompare(b.file) || a.node.pos - b.node.pos,
  );
  for (const d of sorted) files.set(d.file, [...(files.get(d.file) ?? []), d]);
  return { files, keys: new Set(sorted.map((d) => `${d.file}:${d.name}`)) };
}

/** The guide and API reference given to AI help. */
export async function buildReference(src: string, types: TypeFiles): Promise<string> {
  const ts = (await import('typescript')).default;
  const kit = reachable(ts, types, 'index');
  const left = new Map<string, Decl[]>();
  const topics = new Map<string, Decl[][]>();
  for (const [file, list] of kit.files) {
    const core = list.filter((d) => !topicOf(file, d.name));
    if (core.length) left.set(file, core);
    for (const t of TOPICS) {
      const mine = list.filter((d) => inParts(t, file, d.name));
      if (mine.length) topics.set(t.id, [...(topics.get(t.id) ?? []), mine]);
    }
  }
  const body = (files: Iterable<Decl[]>) =>
    [...files].map((list) => list.map((d) => print(ts, d)).join('\n')).join('\n\n');
  const sections = SECTIONS.flatMap(([title, test]) => {
    const mine = [...left].filter(([f]) => test(f));
    for (const [f] of mine) left.delete(f);
    return mine.length ? [`## ${title}\n\n${body(mine.map(([, l]) => l))}`] : [];
  });
  const test = reachable(ts, types, 'test', kit.keys);
  const shared = [...kit.files.values(), ...test.files.values()].flat();
  for (const t of TOPICS) {
    const members = shared
      .filter((d) => t.parts.some((p) => p.startsWith(`${d.name}.`)))
      .map((d) => print(ts, d, t.id));
    const parts = [
      t.reference ? readFileSync(join(src, 'maker', t.reference), 'utf8').trim() : '',
      body(topics.get(t.id) ?? []),
      members.join('\n'),
    ].filter(Boolean);
    if (parts.length) sections.push(inTopic(t.id, `## ${t.title}\n\n${parts.join('\n\n')}`));
  }
  const guide = readFileSync(join(src, 'maker/guide.md'), 'utf8')
    .trim()
    .split(/\n\n(?=#{2,3} )/)
    .map((part) => {
      const t = TOPICS.find((t) => part.startsWith(`### ${t.title}\n`));
      return t ? inTopic(t.id, part.trim()) : part.trim();
    })
    .join('\n\n');
  const matchers = [
    ...new Set(types['/node_modules/vitest/index.d.ts'].match(/\bto[A-Z]\w+/g) ?? []),
  ];
  const css = readFileSync(join(src, 'ui/tokens.css'), 'utf8');
  const root = css.slice(css.indexOf(':root'), css.indexOf('}', css.indexOf(':root')));
  const tokens = (root.match(/--z-[\w-]+:[^;]+;/g) ?? [])
    .filter((t) => !/--z-(display|body|lift-dark|leaf|gold|wood|ease|spring):/.test(t))
    // These follow the board's accent.
    .map((t) => t.replace(/^(--z-(?:accent|tint|deep)):.*;/, '$1;'));
  return [
    guide,
    `## Example\n\n\`\`\`tsx\n${readFileSync(join(src, 'maker/example/game.tsx'), 'utf8').trim()}\n\`\`\``,
    `# CSS tokens\n\nUse as var(--z-name). Fonts are var(--z-display) and var(--z-body).\n${tokens.join(' ')}`,
    "# API reference\n\nImport from 'zolvery'. `<Name> { props }` is a component, and most also take `className`.",
    ...sections,
    `## Tests, from 'zolvery/test'\n\n${body(test.files.values())}`,
    `## From 'vitest'\n\nit, test, describe, beforeEach, expect(actual, message?). Matchers, each with .not: ${matchers.join(', ')}. Also expect.any, expect.anything, expect.objectContaining, expect.arrayContaining, expect.stringContaining. No other matchers exist.`,
  ].join('\n\n');
}
