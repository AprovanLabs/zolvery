// A TypeScript language service over one game's files. Runs in a worker.
import ts from 'typescript';
import type { Problem } from 'zolvery/platform';

export interface TypeProblem extends Problem {
  file: string;
  from: number;
  to: number;
}

export interface Suggestion {
  label: string;
  kind: string;
  insert?: string;
  sort: string;
}

export interface Completions {
  from: number;
  to: number;
  items: Suggestion[];
}

export interface Hover {
  from: number;
  to: number;
  type: string;
  doc: string;
}

export interface LanguageCalls {
  check: { in: { files: Record<string, string> }; out: TypeProblem[] };
  complete: {
    in: { files: Record<string, string>; file: string; pos: number };
    out: Completions | null;
  };
  hover: { in: { files: Record<string, string>; file: string; pos: number }; out: Hover | null };
}

const ROOT = '/game/';
const CODE = /\.(tsx?|jsx?|json)$/;

export function createLanguage(libs: Record<string, string>) {
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    lib: ['lib.es2023.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    strict: true,
    allowJs: true,
    resolveJsonModule: true,
    esModuleInterop: true,
    skipLibCheck: true,
    noEmit: true,
    types: [],
  };
  let own: Record<string, string> = {};
  const versions = new Map<string, number>();
  let version = 0;

  const read = (f: string) => (f.startsWith(ROOT) ? own[f] : libs[f]);
  const exists = (f: string) => read(f) !== undefined;
  const dirs = new Set<string>();
  for (const f of Object.keys(libs)) {
    for (let d = f; d.lastIndexOf('/') > 0; ) {
      d = d.slice(0, d.lastIndexOf('/'));
      dirs.add(d);
    }
  }

  const service = ts.createLanguageService({
    getScriptFileNames: () => ['/assets.d.ts', ...Object.keys(own)],
    getScriptVersion: (f) => String(versions.get(f) ?? 0),
    getProjectVersion: () => String(version),
    getScriptSnapshot: (f) => {
      const text = read(f);
      return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
    },
    getCurrentDirectory: () => '/',
    getCompilationSettings: () => options,
    getDefaultLibFileName: () => '/lib/lib.es2023.d.ts',
    fileExists: exists,
    readFile: read,
    readDirectory: () => [],
    directoryExists: (d) => d === '/' || d === '/game' || d.startsWith(ROOT) || dirs.has(d),
    getDirectories: (d) =>
      [...dirs].filter((x) => x.startsWith(`${d}/`) && !x.slice(d.length + 1).includes('/')),
  });

  const update = (files: Record<string, string>) => {
    const next: Record<string, string> = {};
    for (const [path, text] of Object.entries(files)) {
      if (!CODE.test(path)) continue;
      const f = ROOT + path;
      next[f] = text;
      if (own[f] !== text) {
        versions.set(f, ++version);
      }
    }
    if (Object.keys(own).some((f) => !(f in next))) version++;
    own = next;
  };

  const calls: {
    [K in keyof LanguageCalls]: (i: LanguageCalls[K]['in']) => LanguageCalls[K]['out'];
  } = {
    check({ files }) {
      update(files);
      const out: TypeProblem[] = [];
      for (const f of Object.keys(own)) {
        if (/\.jsx?$/.test(f)) continue;
        const list = [...service.getSyntacticDiagnostics(f), ...service.getSemanticDiagnostics(f)];
        for (const d of list) {
          if (d.category !== ts.DiagnosticCategory.Error || !d.file || d.start === undefined)
            continue;
          const { line, character } = d.file.getLineAndCharacterOfPosition(d.start);
          out.push({
            file: f.slice(ROOT.length),
            line: line + 1,
            column: character,
            from: d.start,
            to: d.start + (d.length ?? 0),
            message: ts.flattenDiagnosticMessageText(d.messageText, '\n').slice(0, 600),
          });
          if (out.length >= 50) return out;
        }
      }
      return out;
    },
    complete({ files, file, pos }) {
      update(files);
      const f = ROOT + file;
      if (!exists(f)) return null;
      const info = service.getCompletionsAtPosition(f, pos, {
        includeCompletionsForModuleExports: false,
        includeCompletionsWithInsertText: true,
      });
      if (!info) return null;
      const text = own[f];
      let from = pos;
      while (from > 0 && /[\w$]/.test(text[from - 1])) from--;
      const span = info.optionalReplacementSpan;
      return {
        from: span ? span.start : from,
        to: pos,
        items: info.entries.slice(0, 800).map((e) => ({
          label: e.name,
          kind: e.kind,
          insert: e.insertText,
          sort: e.sortText,
        })),
      };
    },
    hover({ files, file, pos }) {
      update(files);
      const f = ROOT + file;
      if (!exists(f)) return null;
      const q = service.getQuickInfoAtPosition(f, pos);
      if (!q) return null;
      return {
        from: q.textSpan.start,
        to: q.textSpan.start + q.textSpan.length,
        type: ts.displayPartsToString(q.displayParts).slice(0, 800),
        doc: ts.displayPartsToString(q.documentation).slice(0, 800),
      };
    },
  };
  return calls;
}
