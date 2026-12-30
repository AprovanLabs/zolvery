import { useEffect, useMemo, useRef, useState } from 'react';
import {
  type AssistJob,
  type AssistRequest,
  type AssistStatus,
  type FileChange,
  PROMPT_MAX,
} from 'zolvery/platform';
import { ApiFailure, api, unreachable, useApi } from '../app/api';
import type { EditorHandle } from '../app/features';
import { plural, timeLeft } from '../app/format';
import { Slot } from '../app/registry';
import { Button, Icon } from '../app/ui';
import { ordered } from '../editor/Files';
import { Report } from '../editor/Panels';
import { applied, diff } from './diff';
import './assist.css';

const POLL_MS = 1000;
const running = (j: AssistJob | null) => j?.status === 'thinking' || j?.status === 'checking';
const drop = (id: string) => void api(`/assist/jobs/${id}/cancel`, {}).catch(() => {});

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

const Flag = ({ job, drop }: { job: AssistJob; drop: () => void }) =>
  job.reportable ? <Slot name="assist.suggestion" props={{ job: job.id, reported: drop }} /> : null;

function Proposal({
  job,
  changes,
  handle,
  onAccept,
  onDiscard,
}: {
  job: AssistJob;
  changes: FileChange[];
  handle: EditorHandle;
  onAccept: () => void;
  onDiscard: () => void;
}) {
  const sorted = useMemo(() => {
    const order = ordered(Object.fromEntries(changes.map((c) => [c.path, ''])));
    return order.map((p) => changes.find((c) => c.path === p)!);
  }, [changes]);
  const next = applied(handle.files, changes);
  const passed = job.report?.checks.filter((c) => c.status === 'pass').length ?? 0;
  return (
    <section className="ai-proposal" aria-label="Proposed change">
      <div className="ai-head">
        <Icon name="spark" />
        <p>{job.summary || 'Here is a proposed change.'}</p>
        <Flag job={job} drop={onDiscard} />
      </div>
      <div className="ai-diff">
        {sorted.map((c) => (
          <FileDiff key={c.path} change={c} />
        ))}
      </div>
      <div className="ai-foot">
        {next ? (
          <span className="ai-passed">
            <Icon name="check" size={14} />
            Passed {plural(passed, 'check')}
          </span>
        ) : (
          <span className="mk-error" role="alert">
            You edited these files since asking. Discard this and ask again.
          </span>
        )}
        <Button kind="quiet" onClick={onDiscard}>
          Discard
        </Button>
        <Button
          kind="primary"
          disabled={!next}
          onClick={() => {
            if (!next) return;
            handle.apply(next, 'Applied the AI change');
            onAccept();
          }}
        >
          Accept
        </Button>
      </div>
    </section>
  );
}

export function Assist(handle: EditorHandle) {
  const status = useApi<AssistStatus>('/assist');
  const [latest, setLatest] = useState<AssistStatus>();
  const [prompt, setPrompt] = useState('');
  const [starting, setStarting] = useState(false);
  const [job, setJob] = useState<AssistJob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const current = useRef<AssistJob | null>(null);
  const mounted = useRef(true);
  const box = useRef<HTMLTextAreaElement>(null);

  const show = (j: AssistJob | null) => {
    current.current = j;
    setJob(j);
  };
  const recheck = () =>
    void api<AssistStatus>('/assist').then(
      (s) => mounted.current && setLatest(s),
      () => {},
    );

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // Strict mode remounts at once, so only a real exit drops the job.
      queueMicrotask(() => {
        if (!mounted.current && current.current) drop(current.current.id);
      });
    };
  }, []);

  const id = running(job) ? job!.id : null;
  useEffect(() => {
    if (!id) return;
    let live = true;
    let misses = 0;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const j = await api<AssistJob>(`/assist/jobs/${id}`);
        if (!live) return;
        misses = 0;
        current.current = j;
        setJob(j);
        if (!running(j)) return recheck();
      } catch (e) {
        if (!live) return;
        const passing = unreachable(e) || (e instanceof ApiFailure && e.status === 503);
        if (!passing || ++misses > 5) {
          current.current = null;
          setJob(null);
          setError((e as Error).message);
          return;
        }
      }
      timer = setTimeout(poll, POLL_MS);
    };
    timer = setTimeout(poll, POLL_MS / 2);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [id]);

  const s = latest ?? (status.status === 'ready' ? status.data : null);
  if (!s?.enabled) return null;

  const start = async () => {
    const text = prompt.trim();
    if (!text || starting || running(job)) return;
    if (job) drop(job.id);
    show(null);
    setError(null);
    setStarting(true);
    try {
      const seq = await handle.save();
      const body: AssistRequest = { prompt: text, seq };
      const j = await api<AssistJob>(`/assist/games/${handle.draft.id}`, body);
      if (mounted.current) show(j);
      else drop(j.id);
    } catch (e) {
      setError((e as Error).message);
      recheck();
    } finally {
      setStarting(false);
    }
  };
  const clear = (keep: boolean) => {
    if (current.current) drop(current.current.id);
    show(null);
    setError(null);
    if (!keep) setPrompt('');
    requestAnimationFrame(() => box.current?.focus());
  };

  if (job?.status === 'done' && job.changes?.length)
    return (
      <Proposal
        job={job}
        changes={job.changes}
        handle={handle}
        onAccept={() => clear(false)}
        onDiscard={() => clear(true)}
      />
    );

  if (starting || running(job))
    return (
      <div className="ai-bar">
        <span className="loading" aria-hidden="true" />
        <span className="ai-grow" role="status">
          {job?.status === 'checking' ? 'Testing the change…' : 'Working on a change…'}
        </span>
        <Button kind="quiet" disabled={!job} onClick={() => clear(true)}>
          Stop
        </Button>
      </div>
    );

  const failure =
    error ?? (job?.status === 'failed' ? (job.error ?? 'Something went wrong.') : null);
  const note = job?.status === 'done' ? job.summary || 'Nothing to change.' : null;
  return (
    <div className="ai">
      {(failure || note) && (
        <div className="ai-note">
          <div className="ai-bar">
            <span
              className={failure ? 'ai-grow mk-error' : 'ai-grow'}
              role={failure ? 'alert' : 'status'}
            >
              {failure ?? note}
            </span>
            {job && <Flag job={job} drop={() => clear(true)} />}
            <Button kind="quiet" onClick={() => clear(!!failure)}>
              Dismiss
            </Button>
          </div>
          {job?.report && (
            <details className="ai-why">
              <summary>What went wrong</summary>
              <Report report={job.report} />
            </details>
          )}
        </div>
      )}
      {s.spent ? (
        <div className="ai-bar ai-off">
          <Icon name="spark" />
          <span>
            {s.share
              ? "You've used your share of today's AI budget."
              : "Today's AI budget is used up."}{' '}
            It renews in {timeLeft(Math.max(0, s.renewsAt - Date.now()))}.
          </span>
        </div>
      ) : (
        <form
          className="ai-form"
          onSubmit={(e) => {
            e.preventDefault();
            void start();
          }}
        >
          <div className="ai-box">
            <Icon name="spark" />
            <textarea
              ref={box}
              rows={1}
              aria-label="Ask AI for a change"
              placeholder="Ask AI for a change…"
              maxLength={PROMPT_MAX}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void start();
                }
              }}
            />
            <Button type="submit" disabled={!prompt.trim()}>
              Propose
            </Button>
          </div>
          <p className="ai-fine">
            Sends this game's code to an AI service.{' '}
            <a href="/privacy" target="_blank" rel="noopener">
              Privacy
            </a>
          </p>
        </form>
      )}
    </div>
  );
}
