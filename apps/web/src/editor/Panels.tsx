import { useEffect, useState } from 'react';
import {
  type BoardRestart,
  type CheckReport,
  can,
  type Problem as Issue,
  type MadeLive,
  type PublishResult,
  restartedBoards,
  restartNote,
  type VersionInfo,
  type VersionSource,
} from 'zolvery/platform';
import { takesContent } from 'zolvery/runtime';
import { api, useLoad, useSession } from '../app/api';
import type { EditorHandle } from '../app/features';
import { Slot } from '../app/registry';
import { Link } from '../app/router';
import { Button, ButtonLink, Detail, Icon, Load, Section } from '../app/ui';
import { boardsPage } from '../boards/Board';
import { playPath } from '../play/model';
import { ago, Problem, useAction } from './common';
import type { DraftState, DraftStore } from './draft';
import { CreditLine } from './Remix';

const contentPage = (slug: string) => `${boardsPage(slug)}/content`;

const MARK = { pass: 'check', fail: 'close', skip: 'more' } as const;
const WORD = { pass: 'Passed', fail: 'Failed', skip: 'Skipped' };

export function Issues({
  list,
  go,
}: {
  list: (Issue & { warning?: boolean })[];
  go?: (p: Issue) => void;
}) {
  return (
    <ul className="ed-issues">
      {list.map((p, i) => (
        <li key={i} data-warning={p.warning || undefined}>
          <button type="button" onClick={() => go?.(p)} disabled={!p.file || !go}>
            {p.file && (
              <code>
                {p.file}
                {p.line ? `:${p.line}` : ''}
              </code>
            )}
            <span>{p.message}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function Report({ report, go }: { report: CheckReport; go?: (p: Issue) => void }) {
  return (
    <div className="ed-report">
      <ul className="ed-checks">
        {report.checks.map((c) => (
          <li key={c.id} data-status={c.status}>
            <span className="ed-mark" role="img" aria-label={WORD[c.status]}>
              <Icon name={MARK[c.status]} size={14} />
            </span>
            <span>{c.title}</span>
            {c.detail && <small>{c.detail}</small>}
          </li>
        ))}
      </ul>
      {report.problems.length > 0 && <Issues list={report.problems} go={go} />}
      {report.tests.length > 0 && (
        <details className="ed-tests">
          <summary>All tests</summary>
          <ul className="ed-checks">
            {report.tests.map((t, i) => (
              <li key={i} data-status={t.error ? 'fail' : 'pass'}>
                <span className="ed-mark" role="img" aria-label={t.error ? 'Failed' : 'Passed'}>
                  <Icon name={t.error ? MARK.fail : MARK.pass} size={14} />
                </span>
                <span>{t.name}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Restarts({ list, done }: { list?: BoardRestart[]; done?: boolean }) {
  if (!list?.length) return null;
  return (
    <div className="ed-restarts" role={done ? 'status' : 'note'}>
      {list.map((b) => (
        <p key={b.id}>{restartNote(b, done)}</p>
      ))}
      {!done && <p>Matches in progress won't count.</p>}
    </div>
  );
}

interface PanelProps {
  store: DraftStore;
  state: DraftState;
  go: (p: Issue) => void;
  onReport: (r: CheckReport | null) => void;
}

export function ChecksPanel({ store, state, go, onReport }: PanelProps) {
  const [report, setReport] = useState<CheckReport | null>(null);
  const act = useAction();
  const run = () =>
    act.run(async () => {
      const r = await store.check();
      setReport(r);
      onReport(r);
    });
  useEffect(() => void run(), []);
  return (
    <Section title="Checks">
      <p className="mk-muted">Builds the game, runs its tests, and lets bots play a whole match.</p>
      {act.busy ? (
        <p className="mk-muted">Checking…</p>
      ) : (
        report && <Report report={report} go={go} />
      )}
      <Problem>{act.error}</Problem>
      <Button onClick={run} disabled={act.busy}>
        Run again
      </Button>
      {state.draft.local && (
        <p className="mk-muted">
          To share this game, run <code>zolvery push --publish --yes</code>.
        </p>
      )}
    </Section>
  );
}

export function PublishPanel({ store, state, go, onReport }: PanelProps) {
  const { actor } = useSession();
  const { draft } = state;
  const [note, setNote] = useState('');
  const [reset, setReset] = useState(false);
  const [result, setResult] = useState<PublishResult | null>(null);
  const act = useAction();
  const manifest = state.build?.manifest;
  const canReset = !!draft.live && !!manifest?.boards.length;
  const fresh = canReset && reset;
  const restarts =
    canReset && !fresh && draft.boards ? restartedBoards(draft.boards, manifest!.boards) : [];
  const changed = draft.changed || state.save !== 'saved';

  if (result?.ok) {
    const waits = !!manifest?.daily && !manifest.daily.generated;
    return (
      <Section title="Published">
        <p>
          Version {result.version.number} of {result.version.name} is live.
          {result.version.reset && ' Its leaderboards started fresh.'}
        </p>
        <Restarts list={result.restarted} done />
        {waits && <p className="mk-muted">Players get a daily game on days you add content for.</p>}
        <div className="ed-row">
          {waits && <ButtonLink to={contentPage(result.slug)}>Add daily content</ButtonLink>}
          <ButtonLink to={playPath(result.slug)} kind={waits ? 'secondary' : 'primary'}>
            Play {result.version.name}
          </ButtonLink>
        </div>
      </Section>
    );
  }
  if (!can(actor, 'game.publish', draft)) {
    return (
      <Section title="Publish">
        <p className="mk-muted">A moderator hid this game, so it can't be published right now.</p>
      </Section>
    );
  }
  return (
    <Section title={draft.live ? 'Publish an update' : 'Publish'}>
      <p className="mk-muted">
        {draft.live
          ? `This replaces version ${draft.live}. Matches in progress finish on the old one.`
          : 'Anyone will be able to play this game, and other makers can remix it.'}
      </p>
      <form
        className="ed-form"
        onSubmit={(e) => {
          e.preventDefault();
          act.run(async () => {
            setResult(null);
            const seq = await store.prepare();
            const r = await api<PublishResult>(`${store.path}/publish`, {
              seq,
              note,
              reset: fresh,
            });
            setResult(r);
            onReport(r.report);
            if (r.ok) await store.refresh();
          });
        }}
      >
        <label className="field">
          <span>What changed (optional)</span>
          <input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
        </label>
        <Restarts list={restarts} />
        {canReset && (
          <>
            <label className="kv setup-row">
              <span>Start leaderboards fresh</span>
              <input
                className="switch"
                type="checkbox"
                role="switch"
                aria-checked={reset}
                aria-describedby="ed-reset-note"
                checked={reset}
                onChange={(e) => setReset(e.target.checked)}
              />
            </label>
            <p className="mk-muted" id="ed-reset-note">
              {reset
                ? "Every leaderboard of this game empties, and matches in progress won't count."
                : restarts.length
                  ? 'Other leaderboards keep their results.'
                  : 'Leaderboards keep their results. Start fresh if scoring changed.'}
            </p>
          </>
        )}
        <Button kind="primary" type="submit" disabled={act.busy || (!changed && !fresh)}>
          {act.busy ? 'Checking and publishing…' : draft.live ? 'Publish update' : 'Publish game'}
        </Button>
        {!changed && !fresh && (
          <p className="mk-muted">Nothing has changed since version {draft.live}.</p>
        )}
      </form>
      <Problem>{act.error}</Problem>
      {result && !result.ok && (
        <>
          <Problem>Fix these problems, then publish again.</Problem>
          <Report report={result.report} go={go} />
        </>
      )}
    </Section>
  );
}

export function VersionsPanel({
  store,
  state,
  handle,
  onClose,
}: Pick<PanelProps, 'store' | 'state'> & { handle: EditorHandle; onClose: () => void }) {
  const { actor } = useSession();
  const { draft } = state;
  const list = useLoad(
    `${store.path}/versions#${draft.live}`,
    () => api<VersionInfo[]>(`${store.path}/versions`),
    { keep: true },
  );
  const act = useAction();
  const restore = (v: VersionInfo) =>
    act.run(async () => {
      const { files } = await api<VersionSource>(`${store.path}/versions/${v.number}`);
      store.replace(files, `Copied version ${v.number} into the draft`);
      onClose();
    });
  const [asking, setAsking] = useState<number | null>(null);
  const [restarted, setRestarted] = useState<BoardRestart[]>();
  const live = (v: VersionInfo) =>
    act.run(async () => {
      setRestarted(undefined);
      await store.flush();
      const r = await api<MadeLive>(`${store.path}/versions/${v.number}/live`, {});
      setAsking(null);
      setRestarted(r.restarted);
      await store.refresh();
    });

  return (
    <>
      <Section title="Versions">
        <Restarts list={restarted} done />
        <Load of={list}>
          {(all) =>
            all.length ? (
              <ol className="ed-versions">
                {all.map((v) => (
                  <li key={v.number}>
                    <div>
                      <b>Version {v.number}</b>
                      {v.current && <span className="mk-tag">Live</span>}
                      <small>{ago(v.publishedAt)}</small>
                    </div>
                    {v.note && <p>{v.note}</p>}
                    {v.reset && <p className="mk-muted">Leaderboards started fresh</p>}
                    {asking === v.number && v.restarts ? (
                      <>
                        <Restarts list={v.restarts} />
                        <div className="ed-row">
                          <Button kind="quiet" disabled={act.busy} onClick={() => live(v)}>
                            Make live anyway
                          </Button>
                          <Button kind="quiet" onClick={() => setAsking(null)}>
                            Cancel
                          </Button>
                        </div>
                      </>
                    ) : (
                      <div className="ed-row">
                        <Button kind="quiet" disabled={act.busy} onClick={() => restore(v)}>
                          Copy to draft
                        </Button>
                        {!v.current && can(actor, 'game.publish', draft) && (
                          <Button
                            kind="quiet"
                            disabled={act.busy}
                            onClick={() => (v.restarts ? setAsking(v.number) : live(v))}
                          >
                            Make live
                          </Button>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mk-muted">
                No versions yet. Each time you publish, a version appears here.
              </p>
            )
          }
        </Load>
        <Problem>{act.error}</Problem>
      </Section>
      {(draft.slug || draft.parent) && (
        <Section title="About">
          {draft.slug && (
            <Detail label="Live game">
              <Link className="panel-author" to={playPath(draft.slug)}>
                {playPath(draft.slug)}
              </Link>
            </Detail>
          )}
          {draft.slug && state.build && takesContent(state.build.manifest) && (
            <Detail label="Daily content">
              <Link
                className="panel-author"
                to={contentPage(draft.slug)}
                aria-label="Manage daily content"
              >
                Manage
              </Link>
            </Detail>
          )}
          {draft.parent && <CreditLine parent={draft.parent} />}
        </Section>
      )}
      <Slot name="editor.panel" props={handle} />
    </>
  );
}
