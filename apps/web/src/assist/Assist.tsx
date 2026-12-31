// The conversation beside a game, where its maker asks for changes.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  type AssistCreate,
  type AssistHistory,
  type AssistJob,
  type AssistRequest,
  type AssistStatus,
  changesFit,
  type FileChange,
  withChanges,
} from 'zolvery/platform';
import { useAction, useMedia } from '../app/actions';
import { api, useApi } from '../app/api';
import type { EditorHandle } from '../app/features';
import { ago, plural } from '../app/format';
import { navigate } from '../app/router';
import { Button, Icon, Load, Problem, TextButton } from '../app/ui';
import { ordered } from '../editor/Files';
import { diff } from './diff';
import {
  Balance,
  Composer,
  cancel,
  cost,
  drop,
  Flag,
  running,
  usePoll,
  useStatus,
  Why,
  Working,
} from './parts';

const SIGN = { same: ' ', add: '+', del: '−' };
const WORD = { same: '', add: 'Added: ', del: 'Removed: ' };

function FileDiff({ change }: { change: FileChange }) {
  const d = useMemo(() => diff(change.before, change.after), [change]);
  return (
    <section className="ai-file" aria-label={`Changes to ${change.path}`}>
      <header>
        <code>{change.path}</code>
        {change.before === null && <span className="tag">New</span>}
        {change.after === null && <span className="tag">Removed</span>}
        <span className="ai-tally">
          {d.added > 0 && <span data-kind="add">+{d.added}</span>}
          {d.removed > 0 && <span data-kind="del">−{d.removed}</span>}
        </span>
      </header>
      <div className="ai-lines">
        {d.lines.map((l, i) =>
          l.kind === 'gap' ? (
            <div key={i} className="ai-gap">
              {plural(l.count, 'unchanged line')}
            </div>
          ) : (
            <div key={i} className="ai-line" data-kind={l.kind}>
              <span aria-hidden="true">{l.at}</span>
              <span aria-hidden="true">{SIGN[l.kind]}</span>
              <code>
                {WORD[l.kind] && <span className="sr-only">{WORD[l.kind]}</span>}
                {l.text || ' '}
              </code>
            </div>
          ),
        )}
      </div>
    </section>
  );
}

function Code({ changes }: { changes: FileChange[] }) {
  const [open, setOpen] = useState(false);
  const sorted = useMemo(() => {
    const order = ordered(Object.fromEntries(changes.map((c) => [c.path, ''])));
    return order.map((p) => changes.find((c) => c.path === p)!);
  }, [changes]);
  return (
    <details className="ai-more" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>See the code</summary>
      {open && (
        <div className="ai-diff">
          {sorted.map((c) => (
            <FileDiff key={c.path} change={c} />
          ))}
        </div>
      )}
    </details>
  );
}

const IDEAS = [
  { label: 'Make it look nicer', text: 'Make this look nicer and more polished.' },
  { label: 'Make it harder', text: 'Make this game harder.' },
  { label: 'Add a twist', text: 'Add one small, surprising twist to the rules.' },
  { label: 'Shorter games', text: 'Make games shorter so they finish in a few minutes.' },
];

const isOpen = (j: AssistJob) => !!j.changes && !j.accepted && !j.discarded;
const stopped = (j: AssistJob) => j.status === 'failed' && !!j.discarded;

function outcome(j: AssistJob) {
  if (j.created) return 'Built';
  if (j.accepted) return 'Kept';
  if (j.discarded) return 'Discarded';
  return null;
}

function Talk({
  handle,
  initial,
  status,
  update,
  recheck,
}: {
  handle: EditorHandle;
  initial: AssistHistory;
  status: AssistStatus;
  update: (s: AssistStatus) => void;
  recheck: () => void;
}) {
  const { files, preview, showPreview } = handle;
  const [jobs, setJobs] = useState(initial);
  const [prompt, setPrompt] = useState('');
  const narrow = useMedia('(max-width: 800px)');
  const act = useAction();
  const keep = useAction();
  const box = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);

  const put = (j: AssistJob) =>
    setJobs((all) =>
      all.some((x) => x.id === j.id) ? all.map((x) => (x.id === j.id ? j : x)) : [j, ...all],
    );
  const live = jobs.find(running) ?? null;
  const open = jobs.find(isOpen) ?? null;
  const fits = !!open && changesFit(files, open.changes!);
  const lastKept = jobs.find((j) => j.accepted);

  usePoll(
    live?.id ?? null,
    (j) => {
      if (running(j)) return put(j);
      recheck();
      if (stopped(j)) {
        put(j);
        setPrompt((p) => p || j.prompt);
        return;
      }
      if (j.changes) {
        // A follow-up takes the place of the proposal it built on.
        setJobs((all) =>
          all.map((x) => (x.id === j.id ? j : isOpen(x) && fits ? { ...x, discarded: true } : x)),
        );
        if (narrow) showPreview?.();
      } else {
        put(j);
        if (j.status === 'failed') setPrompt((p) => p || j.prompt);
      }
    },
    (error) => {
      setJobs((all) => all.filter((x) => x.id !== live?.id));
      act.setError(error);
    },
  );

  const send = (text: string, tier?: AssistCreate['tier']) =>
    act.run(async () => {
      keep.setError(null);
      try {
        const seq = await handle.save();
        const body: AssistRequest = {
          prompt: text,
          seq,
          tier,
          ...(fits ? { from: open!.id } : {}),
        };
        put(await api<AssistJob>(`/assist/games/${handle.draft.id}`, body));
        setPrompt('');
      } catch (e) {
        recheck();
        throw e;
      }
    });

  const accept = (j: AssistJob) =>
    keep.run(async () => {
      await handle.save();
      const done = await api<AssistJob>(`/assist/jobs/${j.id}/accept`, {});
      await handle.adopt?.('Kept the change');
      setJobs((all) =>
        all.map((x) => (x.id === done.id ? done : isOpen(x) ? { ...x, discarded: true } : x)),
      );
    });
  const discard = (j: AssistJob) => {
    drop(j.id);
    keep.setError(null);
    put({ ...j, discarded: true });
  };

  const actions = useRef({ accept, discard });
  actions.current = { accept, discard };
  const shown = fits ? open : null;
  useEffect(() => {
    if (!preview) return;
    preview(
      shown && {
        path: `/assist/jobs/${shown.id}/preview`,
        label: 'Previewing this change',
        actions: [
          { label: 'Discard', run: () => actions.current.discard(shown) },
          { label: 'Keep', primary: true, run: () => void actions.current.accept(shown) },
        ],
      },
    );
  }, [preview, shown]);
  useEffect(() => () => preview?.(null), [preview]);

  const newest = jobs[0];
  const mark = `${newest?.id}:${newest?.status}:${act.busy}`;
  useEffect(() => {
    const el = end.current;
    if (el && mark) el.scrollTop = el.scrollHeight;
  }, [mark]);

  const seen = jobs.filter((j) => !stopped(j)).reverse();
  const waiting = act.busy || !!live;

  return (
    <div className="ai">
      <div className="ai-talk" ref={end}>
        {!seen.length && !waiting && (
          <div className="ai-intro">
            <span className="ai-badge">
              <Icon name="spark" size={20} />
            </span>
            <h2>What would you change?</h2>
            <p className="muted">
              Ask for new rules, a different look, or a whole new game. You can try each change
              before you keep it.
            </p>
          </div>
        )}
        {seen.map((j) => {
          const here = j.id === open?.id;
          const undo =
            j === lastKept &&
            !open &&
            !waiting &&
            !!j.changes &&
            changesFit(files, j.changes, true);
          const meta = [outcome(j), cost(j), ago(j.at)].filter(Boolean).join(' · ');
          return (
            <article key={j.id} className="ai-turn">
              <p className="ai-asked">{j.prompt}</p>
              {running(j) ? (
                <Working job={j} onStop={() => void cancel(j.id).catch(() => {})} />
              ) : here ? (
                <section className="ai-proposal" aria-label="Proposed change">
                  <div className="ai-said">
                    <p>{j.summary || 'Here is a proposed change.'}</p>
                    <Flag job={j} drop={() => discard(j)} />
                  </div>
                  {fits ? (
                    <p className="ai-passed">
                      <Icon name="check" size={14} /> Tested and ready to try
                      {j.credits ? <span> · {cost(j)}</span> : null}
                    </p>
                  ) : (
                    <p className="mk-error" role="alert">
                      The game changed since you asked. Discard this and ask again.
                    </p>
                  )}
                  <Code changes={j.changes!} />
                  <Problem>{keep.error}</Problem>
                  <div className="ai-foot">
                    {narrow && fits && (
                      <Button kind="quiet" onClick={showPreview}>
                        Try it
                      </Button>
                    )}
                    <span />
                    <Button kind="quiet" disabled={keep.busy || waiting} onClick={() => discard(j)}>
                      Discard
                    </Button>
                    <Button
                      kind="primary"
                      disabled={!fits || keep.busy || waiting}
                      onClick={() => accept(j)}
                    >
                      Keep
                    </Button>
                  </div>
                </section>
              ) : (
                <div className="ai-reply">
                  <div className="ai-said">
                    {j.status === 'failed' ? (
                      <p className="mk-error" role={j === newest ? 'alert' : undefined}>
                        {j.error ?? 'Something went wrong.'}
                      </p>
                    ) : (
                      <p>{j.summary || 'Nothing to change.'}</p>
                    )}
                    <Flag job={j} drop={() => put({ ...j, reportable: undefined })} />
                  </div>
                  <Why job={j} />
                  <p className="hint ai-meta">
                    <span>{meta}</span>
                    {undo && (
                      <TextButton
                        onClick={() =>
                          handle.apply(withChanges(files, j.changes!, true), 'Took back the change')
                        }
                      >
                        Take back
                      </TextButton>
                    )}
                    {j.created && narrow && j === newest && (
                      <TextButton onClick={showPreview}>Play it</TextButton>
                    )}
                  </p>
                </div>
              )}
            </article>
          );
        })}
        {act.busy && !live && (
          <article className="ai-turn">
            <p className="ai-asked">{prompt}</p>
            <Working job={null} onStop={() => {}} />
          </article>
        )}
      </div>
      <div className="ai-dock">
        <Problem>{act.error}</Problem>
        {!waiting && (
          <Composer
            status={status}
            update={update}
            value={prompt}
            set={setPrompt}
            send={send}
            busy={act.busy || keep.busy}
            label="Ask for a change"
            placeholder={fits ? 'Adjust this change…' : 'Ask for a change…'}
            action="Send"
            ideas={seen.length && !seen.every((j) => j.created) ? undefined : IDEAS}
            box={box}
          />
        )}
        {status.credits && <Balance credits={status.credits} />}
      </div>
    </div>
  );
}

export function Assist(handle: EditorHandle) {
  const { status, loaded, update, recheck } = useStatus();
  const history = useApi<AssistHistory>(`/assist/games/${handle.draft.id}`);
  // A game still being built opens here before it exists.
  const building = history.status === 'ready' && history.data.some((j) => j.created && running(j));
  return (
    <Load of={loaded}>
      {() =>
        status?.enabled && (
          <Load of={history}>
            {(h) =>
              building ? (
                <Arriving job={h.find(running)!} handle={handle} done={history.retry} />
              ) : (
                <Talk
                  handle={handle}
                  initial={h}
                  status={status}
                  update={update}
                  recheck={recheck}
                />
              )
            }
          </Load>
        )
      }
    </Load>
  );
}

function Arriving({
  job,
  handle,
  done,
}: {
  job: AssistJob;
  handle: EditorHandle;
  done: () => void;
}) {
  const [now, setNow] = useState(job);
  usePoll(
    job.id,
    (j) => {
      if (running(j)) return setNow(j);
      if (!j.accepted) return navigate('/make', true);
      void handle.adopt?.().finally(done);
    },
    done,
  );
  return (
    <div className="ai-talk">
      <article className="ai-turn">
        <p className="ai-asked">{job.prompt}</p>
        <Working job={now} fresh onStop={() => void cancel(job.id).catch(() => {})} />
      </article>
    </div>
  );
}
