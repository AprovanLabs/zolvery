import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  type CheckReport,
  type Draft,
  extOf,
  type Problem as Issue,
  iconOf,
  type SourceFiles,
} from 'zolvery/platform';
import type { LogLine } from 'zolvery/runtime';
import { useApi } from '../app/api';
import type { EditorHandle } from '../app/features';
import { Slot } from '../app/registry';
import { BarButton, Button, Load, Notice, Page, Spinner, Tabs } from '../app/ui';
import { Markdown } from '../play/markdown';
import { Code, type Mark } from './Code';
import { MakersOnly, plural, useAction } from './common';
import { DraftStore } from './draft';
import { Asset, dataUrl, Files, ordered } from './Files';
import { Preview } from './Live';
import type { TypeProblem } from './language';
import { ChecksPanel, Issues, PublishPanel, VersionsPanel } from './Panels';
import { checkable, type Language, startLanguage } from './types';
import './editor.css';

const BACK = { to: '/make', label: 'My games' };
const MAX_LOG = 300;
type Panel = 'checks' | 'publish' | 'versions';
type Dock = 'problems' | 'console';

const NARROW = '(max-width: 800px)';
function useNarrow() {
  return useSyncExternalStore(
    (l) => {
      const q = matchMedia(NARROW);
      q.addEventListener('change', l);
      return () => q.removeEventListener('change', l);
    },
    () => matchMedia(NARROW).matches,
  );
}

export default function EditorPage({ params }: { params: Record<string, string> }) {
  return (
    <MakersOnly frame={(n) => <Page back={BACK}>{n}</Page>}>
      <Loader id={params.id} />
    </MakersOnly>
  );
}

function Loader({ id }: { id: string }) {
  const draft = useApi<Draft>(`/maker/games/${encodeURIComponent(id)}`);
  if (draft.status === 'ready') return <Editor initial={draft.data} />;
  return (
    <Page back={BACK}>
      <Load of={draft}>{() => null}</Load>
    </Page>
  );
}

function useTypes(files: SourceFiles, enabled: boolean) {
  const [language, setLanguage] = useState<Language | null>(null);
  const [problems, setProblems] = useState<TypeProblem[]>([]);
  useEffect(() => {
    if (!enabled) return;
    const l = startLanguage();
    setLanguage(l);
    return () => {
      l.close();
      setLanguage(null);
      setProblems([]);
    };
  }, [enabled]);
  useEffect(() => {
    if (!language) return;
    let live = true;
    const t = setTimeout(async () => {
      const found = await language.call('check', { files: checkable(files) });
      if (live && found) setProblems(found);
    }, 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [language, files]);
  return { language, problems };
}

function Console({ lines }: { lines: LogLine[] }) {
  const end = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (end.current) end.current.scrollTop = end.current.scrollHeight;
  }, [lines]);
  if (!lines.length)
    return <p className="mk-muted ed-empty">Output from console.log in your game shows here.</p>;
  return (
    <ol className="ed-console" ref={end} aria-label="Console output">
      {lines.map((l, i) => (
        <li key={i} data-level={l.level}>
          <small>{l.from}</small>
          <span>{l.text}</span>
        </li>
      ))}
    </ol>
  );
}

function Editor({ initial }: { initial: Draft }) {
  const [store] = useState(() => new DraftStore(initial));
  const state = useSyncExternalStore(store.subscribe, store.get);
  const { draft, files, build } = state;
  const narrow = useNarrow();
  const [chosen, setChosen] = useState('');
  const [reveal, setReveal] = useState<{ line: number; column?: number } | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [dock, setDock] = useState<Dock | null>(null);
  const [view, setView] = useState<'game' | 'code'>('game');
  const [lines, setLines] = useState<LogLine[]>([]);
  const [checked, setChecked] = useState<{ files: SourceFiles; problems: Issue[] } | null>(null);
  const act = useAction();

  useEffect(() => store.open(), [store]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (!store.unsaved) return;
      void store.flush().catch(() => {});
      e.preventDefault();
    };
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [store]);

  const file = Object.hasOwn(files, chosen) ? chosen : (ordered(files)[0] ?? '');
  const body = files[file];
  const { language, problems: typed } = useTypes(files, !narrow);

  const marks = useMemo<Mark[]>(() => {
    const errors: Mark[] = [...state.problems];
    if (checked?.files === files && !errors.length) errors.push(...checked.problems);
    const at = (p: Issue) => `${p.file}:${p.line}`;
    const taken = new Set(errors.filter((p) => p.line).map(at));
    return [
      ...errors,
      ...typed.filter((p) => !taken.has(at(p))).map((p) => ({ ...p, warning: true })),
    ];
  }, [state.problems, checked, files, typed]);
  const here = useMemo(() => marks.filter((m) => m.file === file), [marks, file]);
  const errors = marks.filter((m) => !m.warning);
  const broken = new Set(errors.flatMap((m) => (m.file ? [m.file] : [])));

  // Open the problems list when a build first fails.
  const failing = state.problems.length > 0;
  useEffect(() => {
    if (failing) setDock((d) => d ?? 'problems');
  }, [failing]);

  const onLog = useCallback(
    (more: LogLine[]) => setLines((l) => [...l, ...more].slice(-MAX_LOG)),
    [],
  );
  const onReport = useCallback(
    (r: CheckReport | null) => setChecked(r && { files: store.get().files, problems: r.problems }),
    [store],
  );
  const open = (path: string) => {
    setChosen(path);
    setReveal(null);
  };
  const go = (p: Issue) => {
    if (!p.file || !Object.hasOwn(store.get().files, p.file)) return;
    setChosen(p.file);
    setReveal(p.line ? { line: p.line, column: p.column } : null);
    setView('code');
    if (narrow) setPanel(null);
  };
  const toggle = (p: Panel) => setPanel((now) => (now === p ? null : p));
  const save = () => void store.flush().catch(() => {});

  const handle: EditorHandle = {
    draft,
    files,
    file,
    problems: marks,
    apply: (next, label = 'Applied a change') => store.replace(next, label),
    save: store.flush,
  };

  const iconFile = iconOf(files);
  const icon = iconFile ? dataUrl(iconFile, files[iconFile]) : draft.icon;
  const status =
    state.save === 'pending' || state.save === 'saving'
      ? 'Saving…'
      : state.save !== 'saved'
        ? 'Not saved'
        : state.building
          ? 'Building…'
          : 'Saved';
  const shared = { store, state, go, onReport };
  const summary = errors.length
    ? plural(errors.length, 'problem')
    : marks.length
      ? plural(marks.length, 'type warning')
      : 'No problems';

  return (
    <Page
      title={draft.name}
      icon={icon}
      back={draft.local ? undefined : BACK}
      actions={
        <>
          <span className="ed-status" role="status">
            {status}
          </span>
          <BarButton
            icon="check"
            label="Check"
            aria-expanded={panel === 'checks'}
            onClick={() => toggle('checks')}
          />
          {!draft.local && (
            <>
              <BarButton
                icon="clock"
                label="Versions"
                aria-expanded={panel === 'versions'}
                onClick={() => toggle('versions')}
              />
              <Button
                kind="primary"
                className="ed-publish"
                aria-expanded={panel === 'publish'}
                onClick={() => toggle('publish')}
              >
                Publish
              </Button>
            </>
          )}
        </>
      }
    >
      <div className="ed" data-view={view} data-narrow={narrow || undefined}>
        {(state.save === 'error' || state.save === 'conflict') && (
          <div className="ed-banner" role="alert">
            <span>{act.error ?? state.saveError}</span>
            {state.save === 'conflict' ? (
              <>
                <Button kind="quiet" onClick={() => act.run(() => store.reload())}>
                  Load theirs
                </Button>
                <Button kind="quiet" onClick={() => act.run(() => store.overwrite())}>
                  Keep mine
                </Button>
              </>
            ) : (
              <Button kind="quiet" onClick={save}>
                Try again
              </Button>
            )}
          </div>
        )}
        {state.undo && (
          <div className="ed-banner" role="status">
            <span>{state.undo.label}</span>
            <Button kind="quiet" onClick={() => store.undo()}>
              Undo
            </Button>
            <BarButton icon="close" label="Dismiss" compact onClick={store.dismissUndo} />
          </div>
        )}
        {draft.hidden && (
          <div className="ed-banner">
            <span>A moderator hid this game. Only you can see it.</span>
          </div>
        )}
        {narrow && (
          <div className="ed-switch">
            <Tabs
              label="View"
              value={view}
              onChange={setView}
              tabs={[
                { id: 'game', label: 'Game' },
                { id: 'code', label: errors.length ? `Code (${errors.length})` : 'Code' },
              ]}
            />
          </div>
        )}
        <div className="ed-body">
          <section className="ed-left" aria-label="Code">
            <Files
              store={store}
              files={files}
              file={file}
              broken={broken}
              compact={narrow}
              onOpen={open}
            />
            {body === undefined ? (
              <div className="ed-code ed-empty">
                <p className="mk-muted">This game has no files. Add a game.tsx to start.</p>
              </div>
            ) : typeof body === 'string' ? (
              <>
                {extOf(file) === '.svg' && (
                  <img className="ed-thumb" src={dataUrl(file, body)} alt={file} />
                )}
                <Code
                  path={file}
                  text={body}
                  marks={here}
                  language={language}
                  files={() => checkable(store.get().files)}
                  onChange={(text) => store.edit(file, text)}
                  onSave={save}
                  reveal={reveal}
                  compact={narrow}
                  layout={dock}
                />
              </>
            ) : (
              <Asset path={file} file={body} />
            )}
            <div className="ed-assist">
              <Slot name="editor.assist" props={handle} />
            </div>
            <div className="ed-dock" data-open={dock || undefined}>
              <div className="ed-dockbar">
                <Button
                  kind="quiet"
                  aria-pressed={dock === 'problems'}
                  data-bad={errors.length > 0 || undefined}
                  onClick={() => setDock(dock === 'problems' ? null : 'problems')}
                >
                  {summary}
                </Button>
                <Button
                  kind="quiet"
                  aria-pressed={dock === 'console'}
                  onClick={() => setDock(dock === 'console' ? null : 'console')}
                >
                  Console{lines.length ? ` (${lines.length})` : ''}
                </Button>
                {dock === 'console' && lines.length > 0 && (
                  <Button kind="quiet" className="ed-push" onClick={() => setLines([])}>
                    Clear
                  </Button>
                )}
              </div>
              {dock === 'problems' &&
                (marks.length ? (
                  <Issues list={marks} go={go} />
                ) : (
                  <p className="mk-muted ed-empty">Nothing to fix.</p>
                ))}
              {dock === 'console' && <Console lines={lines} />}
            </div>
          </section>
          <section className="ed-right" aria-label="Preview">
            {file === 'rules.md' && typeof body === 'string' && !narrow && (
              <div className="ed-guide">
                <h2 className="section-title">Rules preview</h2>
                <Markdown source={body} />
              </div>
            )}
            {/* Kept mounted so the match survives a look at the rules. */}
            <div
              className="ed-live"
              hidden={file === 'rules.md' && typeof body === 'string' && !narrow}
            >
              {build ? (
                <Preview build={build} stale={failing} onLog={onLog} />
              ) : failing ? (
                <Notice
                  title="The game didn't build"
                  action={
                    errors[0]?.file ? (
                      <Button onClick={() => go(errors[0])}>Show the problem</Button>
                    ) : (
                      <Button onClick={() => store.rebuild()}>Try again</Button>
                    )
                  }
                >
                  {errors[0]?.message}
                </Notice>
              ) : (
                <Spinner />
              )}
            </div>
          </section>
          {panel && (
            <aside
              className="ed-panel"
              aria-label={panel}
              onKeyDown={(e) => e.key === 'Escape' && setPanel(null)}
            >
              <div className="ed-close">
                <BarButton
                  icon="close"
                  label="Close panel"
                  compact
                  onClick={() => setPanel(null)}
                />
              </div>
              {panel === 'checks' && <ChecksPanel {...shared} />}
              {panel === 'publish' && <PublishPanel {...shared} />}
              {panel === 'versions' && (
                <VersionsPanel {...shared} handle={handle} onClose={() => setPanel(null)} />
              )}
            </aside>
          )}
        </div>
      </div>
    </Page>
  );
}
