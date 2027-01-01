import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  type CheckReport,
  can,
  type Draft,
  extOf,
  type Problem as Issue,
  iconOf,
  type SourceFiles,
} from 'zolvery/platform';
import type { LogLine } from 'zolvery/runtime';
import { useAction, useMedia } from '../app/actions';
import { useApi, useLoad, useSession } from '../app/api';
import type { EditorHandle, OtherBuild } from '../app/features';
import { plural } from '../app/format';
import { leaves } from '../app/motion';
import { assists, Slot } from '../app/registry';
import { BarButton, Button, ChoiceRow, Load, Notice, Page, Spinner, Tabs } from '../app/ui';
import { Markdown } from '../play/markdown';
import { Code, type Mark } from './Code';
import { MakersOnly } from './common';
import { type Build, DraftStore, fetchBuild } from './draft';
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
type View = 'game' | 'assist' | 'code';

export default function EditorPage({ params }: { params: Record<string, string> }) {
  return (
    <MakersOnly frame={(n) => <Page back={BACK}>{n}</Page>}>
      <Loader id={params.id} />
    </MakersOnly>
  );
}

function Loader({ id }: { id: string }) {
  const { actor } = useSession();
  const draft = useApi<Draft>(`/maker/games/${encodeURIComponent(id)}`);
  const help = useLoad(`assist:${actor.id}`, () => assists(actor).catch(() => false));
  if (draft.status === 'ready' && help.status === 'ready')
    return <Editor initial={draft.data} assisted={help.data && !draft.data.local} />;
  return (
    <Page back={BACK}>
      <Load of={draft}>{() => <Spinner />}</Load>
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

/** Another build shown in place of the draft's, such as a proposed change. */
function useOther() {
  const [other, setOther] = useState<OtherBuild | null>(null);
  const [built, setBuilt] = useState<{ path: string; build: Build | null; error?: string }>();
  const count = useRef(0);
  const path = other?.path;
  useEffect(() => {
    if (!path) return setBuilt(undefined);
    let over = false;
    void fetchBuild(path, () => over).then((r) => {
      if (over) return;
      setBuilt(
        r.ok
          ? { path, build: { ...r, id: --count.current } }
          : { path, build: null, error: r.problems[0]?.message },
      );
    });
    return () => {
      over = true;
    };
  }, [path]);
  const now = built && built.path === path ? built : null;
  return { other, setOther, now };
}
const never = async () => {};

function Editor({ initial, assisted }: { initial: Draft; assisted: boolean }) {
  const { actor } = useSession();
  const [store] = useState(() => new DraftStore(initial));
  const state = useSyncExternalStore(store.subscribe, store.get);
  const { draft, files, build } = state;
  const narrow = useMedia('(max-width: 800px)');
  const [chosen, setChosen] = useState('');
  const [reveal, setReveal] = useState<{ line: number; column?: number } | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [dock, setDock] = useState<Dock | null>(null);
  // A game just made opens on its board, where only one pane fits.
  const [view, setView] = useState<View>(() =>
    assisted && new URLSearchParams(location.search).get('view') !== 'game' ? 'assist' : 'game',
  );
  const [before, setBefore] = useState(false);
  const { other, setOther, now: trial } = useOther();
  // On a wide screen the game always shows, so `game` means the pane last used there.
  const [pane, setPane] = useState<'assist' | 'code'>(assisted ? 'assist' : 'code');
  const show = useCallback((v: View) => {
    setView(v);
    if (v !== 'game') setPane(v);
  }, []);
  const path = other?.path;
  useEffect(() => setBefore(false), [path]);
  const showPreview = useCallback(() => setView('game'), []);
  const coding = pane === 'code';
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
  // Once started, type checking stays on across panes.
  const [coded, setCoded] = useState(coding);
  if (coding && !coded) setCoded(true);
  const { language, problems: typed } = useTypes(files, !narrow && coded);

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
    show('code');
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
    refresh: () => store.refresh(),
    adopt: store.adopt,
    preview: setOther,
    showPreview,
  };

  const iconFile = iconOf(files);
  const icon = iconFile ? dataUrl(iconFile, files[iconFile]) : null;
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

  const codeTab = errors.length ? `Code (${errors.length})` : 'Code';
  const rules = coding && file === 'rules.md' && typeof body === 'string' && !narrow;
  const trying = !!other && !before;
  // The draft stays up while the other build loads, so the match carries over.
  const shown = trying && trial ? trial.build : build;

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
          {(coding || panel === 'checks') && (
            <BarButton
              icon="check"
              label="Check"
              aria-expanded={panel === 'checks'}
              onClick={() => toggle('checks')}
            />
          )}
          {!draft.local && !can(actor, 'game.edit', draft) ? (
            <span className="tag ed-private" title="Only you can see this game">
              Private
            </span>
          ) : (
            !draft.local && (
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
            )
          )}
        </>
      }
    >
      <div
        className="ed"
        data-view={view}
        data-pane={assisted ? pane : undefined}
        data-narrow={narrow || undefined}
      >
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
              onChange={show}
              tabs={[
                { id: 'game', label: 'Game' },
                ...(assisted ? [{ id: 'assist' as const, label: 'Design' }] : []),
                { id: 'code', label: codeTab },
              ]}
            />
          </div>
        )}
        <div className="ed-body">
          <section className="ed-left" aria-label={coding ? 'Code' : 'Design'}>
            {assisted && !narrow && (
              <div className="ed-switch ed-panes">
                <Tabs
                  label="Edit with"
                  value={pane}
                  onChange={show}
                  tabs={[
                    { id: 'assist', label: 'Design' },
                    { id: 'code', label: codeTab },
                  ]}
                />
              </div>
            )}
            {assisted && (
              // Kept mounted so a request in progress survives a look at the code.
              <div className="ed-assist" hidden={coding}>
                <Slot name="editor.assist" props={handle} />
              </div>
            )}
            {coding && (
              <>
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
              </>
            )}
          </section>
          <section className="ed-right" aria-label="Preview">
            {other && (
              <div className="ed-trial">
                <span role="status">
                  {!trying ? 'Before this change' : trial ? other.label : 'Loading the preview…'}
                </span>
                {build && (
                  <ChoiceRow
                    label="Compare"
                    value={before ? 'before' : 'after'}
                    onChange={(v) => setBefore(v === 'before')}
                    options={[
                      { value: 'before', label: 'Before' },
                      { value: 'after', label: 'After' },
                    ]}
                  />
                )}
                {narrow && other.actions && (
                  <div className="ed-trial-actions">
                    {other.actions.map((a) => (
                      <Button
                        key={a.label}
                        kind={a.primary ? 'primary' : 'quiet'}
                        onClick={() => {
                          a.run();
                          if (!a.primary) show('assist');
                        }}
                      >
                        {a.label}
                      </Button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {rules && !trying && (
              <div className="ed-guide">
                <h2 className="section-title">Rules preview</h2>
                <Markdown source={body} />
              </div>
            )}
            {/* Kept mounted so the match survives a look at the rules. */}
            <div className="ed-live" hidden={rules && !trying}>
              {shown ? (
                <Preview
                  build={shown}
                  stale={failing && !trying}
                  renew={trying ? never : store.renew}
                  onLog={onLog}
                  simple={!coding}
                />
              ) : trying && trial ? (
                <Notice title="This preview didn't open">
                  {trial.error ?? 'You can still keep or discard the change.'}
                </Notice>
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
              ref={leaves}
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
              {panel === 'publish' && <PublishPanel {...shared} handle={handle} />}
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
