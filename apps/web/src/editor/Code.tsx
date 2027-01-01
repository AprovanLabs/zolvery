import {
  autocompletion,
  type Completion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
} from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { css } from '@codemirror/lang-css';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import {
  bracketMatching,
  HighlightStyle,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
} from '@codemirror/language';
import { type Diagnostic, lintGutter, lintKeymap, setDiagnostics } from '@codemirror/lint';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { EditorState, type Extension } from '@codemirror/state';
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  hoverTooltip,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import { tags as t } from '@lezer/highlight';
import { useEffect, useRef } from 'react';
import { extOf, type Problem } from 'zolvery/platform';
import type { TypeProblem } from './language';
import type { Language } from './types';

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.operatorKeyword], color: '#7c3aad' },
  { tag: [t.string, t.regexp, t.attributeValue], color: '#1a7f4b' },
  { tag: [t.number, t.bool, t.null, t.atom], color: '#b45309' },
  { tag: [t.comment], color: '#8a8a94', fontStyle: 'italic' },
  { tag: [t.typeName, t.className, t.tagName], color: '#3059d4' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: '#0e6f8c' },
  { tag: [t.propertyName, t.attributeName], color: '#3f3f46' },
  { tag: [t.definition(t.variableName)], color: '#18181b', fontWeight: '600' },
]);

const theme = EditorView.theme({
  '&': { height: '100%', fontSize: '13px' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    lineHeight: '1.6',
  },
  '.cm-content': { padding: '12px 0 40vh' },
  '.cm-gutters': { background: '#fff', border: 'none', color: '#a1a1aa', paddingLeft: '6px' },
  '.cm-activeLine': { background: 'rgba(24, 24, 27, 0.03)' },
  '.cm-tooltip': {
    border: '1px solid #e7e7ea',
    borderRadius: '10px',
    boxShadow: '0 12px 40px rgba(0, 0, 0, 0.12)',
    overflow: 'hidden',
    animation: 'var(--fade)',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul': { fontFamily: 'inherit', maxHeight: '260px' },
  '.cm-tooltip-autocomplete ul li[aria-selected]': { background: '#e6ecfb', color: '#18181b' },
  '.cm-panels': { background: '#f3f3f5', borderColor: '#eeeef0' },
});

const KINDS: Record<string, string> = {
  method: 'method',
  function: 'function',
  property: 'property',
  getter: 'property',
  var: 'variable',
  let: 'variable',
  const: 'constant',
  'local var': 'variable',
  parameter: 'variable',
  interface: 'interface',
  type: 'type',
  class: 'class',
  keyword: 'keyword',
  module: 'namespace',
  enum: 'enum',
  'enum member': 'constant',
};

export type Mark = Problem & Partial<Pick<TypeProblem, 'from' | 'to'>> & { warning?: boolean };

function languageOf(path: string): Extension {
  const ext = extOf(path);
  if (ext === '.css') return css();
  if (ext === '.json') return json();
  if (/\.[jt]sx?$/.test(ext))
    return javascript({ jsx: ext.endsWith('x'), typescript: ext.startsWith('.ts') });
  return EditorView.lineWrapping;
}

function diagnostics(state: EditorState, marks: Mark[]): Diagnostic[] {
  const doc = state.doc;
  const out: Diagnostic[] = [];
  for (const m of marks) {
    let from: number;
    let to: number;
    if (m.from !== undefined && m.to !== undefined) {
      from = Math.min(m.from, doc.length);
      to = Math.min(m.to, doc.length);
    } else if (m.line) {
      const line = doc.line(Math.max(1, Math.min(m.line, doc.lines)));
      from = Math.min(line.from + (m.column ?? 0), line.to);
      to = Math.max(from, line.to);
      if (from === to && from > line.from) from--;
    } else continue;
    out.push({ from, to, severity: m.warning ? 'warning' : 'error', message: m.message });
  }
  return out;
}

interface Props {
  path: string;
  text: string;
  marks: Mark[];
  language: Language | null;
  files: () => Record<string, string>;
  onChange: (text: string) => void;
  onSave: () => void;
  /** A line to reveal. A new object reveals it again. */
  reveal: { line: number; column?: number } | null;
  compact?: boolean;
  /** Changes when the space around the code changes, to keep the cursor in view. */
  layout?: string | null;
}

export function Code(props: Props) {
  const { path, text, marks, language, reveal, compact, layout } = props;
  const target = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const latest = useRef(props);
  latest.current = props;
  // Each file keeps its own undo history and cursor.
  const states = useRef(new Map<string, EditorState>());
  const shown = useRef(path);
  const keptFor = useRef(language);

  useEffect(() => {
    const assist = !!language && /\.tsx?$/.test(path);
    const current = (doc: string) => ({ ...latest.current.files(), [path]: doc });

    const smart: Extension[] = assist
      ? [
          autocompletion({
            override: [
              async (ctx) => {
                const word = ctx.matchBefore(/[\w$]*/);
                const before = ctx.state.sliceDoc(Math.max(0, ctx.pos - 1), ctx.pos);
                if (!ctx.explicit && !word?.text && !/["'.<]/.test(before)) return null;
                const r = await language.call('complete', {
                  files: current(ctx.state.doc.toString()),
                  file: path,
                  pos: ctx.pos,
                });
                if (!r?.items.length || ctx.aborted) return null;
                const options: Completion[] = r.items.map((i) => ({
                  label: i.label,
                  apply: i.insert,
                  type: KINDS[i.kind],
                  boost: i.sort.startsWith('0') ? 2 : i.sort < '15' ? 1 : i.sort >= 'z' ? -2 : 0,
                }));
                return { from: r.from, options, validFor: /^[\w$]*$/ };
              },
            ],
          }),
          hoverTooltip(
            async (v, pos) => {
              const h = await language.call('hover', {
                files: current(v.state.doc.toString()),
                file: path,
                pos,
              });
              if (!h) return null;
              return {
                pos: h.from,
                end: h.to,
                above: true,
                create: () => {
                  const dom = document.createElement('div');
                  dom.className = 'ed-hover';
                  const code = dom.appendChild(document.createElement('code'));
                  code.textContent = h.type;
                  if (h.doc) dom.appendChild(document.createElement('p')).textContent = h.doc;
                  return { dom };
                },
              };
            },
            { hoverTime: 400 },
          ),
        ]
      : [autocompletion()];

    const doc = latest.current.text;
    const kept = states.current.get(path);
    const state =
      kept && kept.doc.toString() === doc && keptFor.current === language
        ? kept
        : EditorState.create({
            doc,
            extensions: [
              lineNumbers(),
              lintGutter(),
              history(),
              drawSelection(),
              indentOnInput(),
              indentUnit.of('  '),
              bracketMatching(),
              closeBrackets(),
              highlightActiveLine(),
              highlightSelectionMatches(),
              syntaxHighlighting(highlight),
              theme,
              languageOf(path),
              compact ? EditorView.lineWrapping : [],
              smart,
              EditorView.contentAttributes.of({ 'aria-label': `Code of ${path}` }),
              keymap.of([
                {
                  key: 'Mod-s',
                  preventDefault: true,
                  run: () => {
                    latest.current.onSave();
                    return true;
                  },
                },
                ...closeBracketsKeymap,
                ...defaultKeymap,
                ...searchKeymap,
                ...historyKeymap,
                ...completionKeymap,
                ...lintKeymap,
                indentWithTab,
              ]),
              EditorView.updateListener.of((u) => {
                if (u.docChanged && latest.current.path === path) {
                  const now = u.state.doc.toString();
                  if (now !== latest.current.text) latest.current.onChange(now);
                }
              }),
            ],
          });
    if (keptFor.current !== language) states.current.clear();
    keptFor.current = language;
    shown.current = path;
    view.current ??= new EditorView({ state, parent: target.current! });
    if (view.current.state !== state) view.current.setState(state);
    return () => {
      if (view.current) states.current.set(path, view.current.state);
    };
  }, [path, language, compact]);

  useEffect(
    () => () => {
      view.current?.destroy();
      view.current = null;
    },
    [],
  );

  // Outside changes, such as restoring a version.
  useEffect(() => {
    const v = view.current;
    if (!v || shown.current !== path) return;
    const now = v.state.doc.toString();
    if (now !== text && now !== text.replace(/\r\n?/g, '\n'))
      v.dispatch({ changes: { from: 0, to: now.length, insert: text } });
  }, [text, path]);

  useEffect(() => {
    const v = view.current;
    if (v) v.dispatch(setDiagnostics(v.state, diagnostics(v.state, marks)));
  }, [marks, path, language]);

  useEffect(() => {
    const v = view.current;
    if (v?.hasFocus && layout)
      v.dispatch({ effects: EditorView.scrollIntoView(v.state.selection.main.head) });
  }, [layout]);

  useEffect(() => {
    const v = view.current;
    if (!v || !reveal) return;
    const line = v.state.doc.line(Math.max(1, Math.min(reveal.line, v.state.doc.lines)));
    const at = Math.min(line.from + (reveal.column ?? 0), line.to);
    v.dispatch({
      selection: { anchor: at },
      effects: EditorView.scrollIntoView(at, { y: 'center' }),
    });
    v.focus();
  }, [reveal]);

  return <div ref={target} className="ed-code" />;
}
