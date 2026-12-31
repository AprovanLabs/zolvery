// What starting a game and changing one have in common.
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import {
  type AssistJob,
  type AssistRequest,
  type AssistStatus,
  type AssistTier,
  type Credits,
  can,
  changesFit,
  defaultTier,
  isRunning,
  NEW_ICON,
  OTHER_ICON,
  PROMPT_MAX,
  withChanges,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import { ApiFailure, api, explain, unreachable, useLoad, useSession } from '../app/api';
import type { EditorHandle } from '../app/features';
import { fullDate, number, plural, timeLeft } from '../app/format';
import { Slot } from '../app/registry';
import { Button, Chips, Icon, Pick, Problem } from '../app/ui';
import { Report } from '../editor/Panels';
import { Agree } from '../terms';
import { assistStatus, forgetStatus } from './status';
import './assist.css';

const POLL_MS = 1000;
export const running = isRunning;
export const cancel = (id: string) => api(`/assist/jobs/${id}/cancel`, {});
export const drop = (id: string) => void cancel(id).catch(() => {});

/** The player's standing with AI help, kept current. */
export function useStatus() {
  const { actor } = useSession();
  const loaded = useLoad(`${actor.id}:${actor.plan ?? ''}`, () => assistStatus(actor));
  const [latest, set] = useState<AssistStatus>();
  const update = useCallback((s: AssistStatus) => {
    forgetStatus();
    set(s);
  }, []);
  const recheck = useCallback(() => {
    api<AssistStatus>('/assist').then(update, () => {});
  }, [update]);
  const status = latest ?? (loaded.status === 'ready' ? loaded.data : null);
  return { loaded, status, update, recheck };
}

/** Follows a running request until it ends. */
export function usePoll(
  id: string | null,
  on: (job: AssistJob) => void,
  lost: (error: string) => void,
) {
  const to = useRef({ on, lost });
  to.current = { on, lost };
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
        to.current.on(j);
        if (!running(j)) return;
      } catch (e) {
        if (!live) return;
        const passing = unreachable(e) || (e instanceof ApiFailure && e.status === 503);
        if (!passing || ++misses > 8) return to.current.lost(explain(e));
      }
      timer = setTimeout(poll, POLL_MS);
    };
    timer = setTimeout(poll, POLL_MS / 2);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [id]);
}

const isOpen = (j: AssistJob) => !!j.changes && !j.accepted && !j.discarded;
export const stopped = (j: AssistJob) => j.status === 'failed' && !!j.discarded;

/**
 * One conversation about a draft: asking, following the answer, and keeping,
 * discarding, or taking back what it proposes.
 */
export function useTalk({
  handle,
  initial,
  recheck,
  kept,
  icon,
  proposed,
}: {
  handle: EditorHandle;
  initial: AssistJob[];
  recheck: () => void;
  /** What the editor says once a proposal is kept. */
  kept: string;
  icon?: true;
  proposed?: () => void;
}) {
  const { files } = handle;
  const [jobs, setJobs] = useState(initial);
  const [prompt, setPrompt] = useState('');
  const act = useAction();
  const keep = useAction();

  const put = (j: AssistJob) =>
    setJobs((all) =>
      all.some((x) => x.id === j.id) ? all.map((x) => (x.id === j.id ? j : x)) : [j, ...all],
    );
  const live = jobs.find(running) ?? null;
  const open = jobs.find(isOpen) ?? null;
  const fits = !!open && changesFit(files, open.changes!);
  const lastKept = jobs.find((j) => j.accepted);
  const waiting = act.busy || !!live;
  const restore = (j: AssistJob) => {
    if (icon && (j.prompt === NEW_ICON || j.prompt === OTHER_ICON)) return;
    setPrompt((p) => p || j.prompt);
  };

  usePoll(
    live?.id ?? null,
    (j) => {
      if (running(j)) return put(j);
      recheck();
      if (stopped(j)) {
        put(j);
        restore(j);
        return;
      }
      if (j.changes) {
        // A follow-up takes the place of the proposal it built on.
        setJobs((all) =>
          all.map((x) => (x.id === j.id ? j : isOpen(x) && fits ? { ...x, discarded: true } : x)),
        );
        proposed?.();
      } else {
        put(j);
        if (j.status === 'failed') restore(j);
      }
    },
    (error) => {
      setJobs((all) => all.filter((x) => x.id !== live?.id));
      act.setError(error);
    },
  );

  const send = (text: string, tier?: AssistTier) =>
    act.run(async () => {
      keep.setError(null);
      try {
        const seq = await handle.save();
        const body: AssistRequest = {
          prompt: text,
          seq,
          tier,
          ...(fits ? { from: open!.id } : {}),
          ...(icon ? { icon } : {}),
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
      await handle.adopt?.(kept);
      setJobs((all) =>
        all.map((x) => (x.id === done.id ? done : isOpen(x) ? { ...x, discarded: true } : x)),
      );
    });
  const discard = (j: AssistJob) => {
    drop(j.id);
    keep.setError(null);
    put({ ...j, discarded: true });
  };
  /** The latest kept change, while it can be taken back. */
  const undoable =
    lastKept && !open && !waiting && lastKept.changes && changesFit(files, lastKept.changes, true)
      ? lastKept
      : null;
  const undo = (label: string) =>
    undoable && handle.apply(withChanges(files, undoable.changes!, true), label);

  return {
    jobs,
    put,
    prompt,
    setPrompt,
    act,
    keep,
    live,
    open,
    fits,
    waiting,
    send,
    accept,
    discard,
    undoable,
    undo,
  };
}

export const Flag = ({ job, drop }: { job: AssistJob; drop: () => void }) =>
  job.reportable ? <Slot name="assist.suggestion" props={{ job: job.id, reported: drop }} /> : null;

/** Why a request failed, with the details for those who want them. */
export function Why({ job }: { job: AssistJob }) {
  const { actor } = useSession();
  if (!job.report || job.status !== 'failed' || !can(actor, 'game.create')) return null;
  return (
    <details className="ai-more">
      <summary>What went wrong</summary>
      <Report report={job.report} />
    </details>
  );
}

export const cost = (j: AssistJob) =>
  j.credits === undefined ? null : j.credits ? plural(j.credits, 'credit') : 'No credits used';

/** Progress of a request, with a way to stop it. */
export function Working({
  job,
  fresh,
  icon,
  onStop,
}: {
  job: AssistJob | null;
  fresh?: boolean;
  icon?: boolean;
  onStop: () => void;
}) {
  const [now, setNow] = useState(Date.now);
  const [stopping, setStopping] = useState(false);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const secs = job ? Math.max(0, Math.floor((now - job.at) / 1000)) : 0;
  const drawing = job?.status === 'drawing';
  const steps = icon
    ? ['Drawing your icon']
    : fresh
      ? ['Designing your game', 'Testing that it plays', 'Drawing its icon', 'Ready to play']
      : ['Making the change', 'Testing that it plays', ...(drawing ? ['Drawing its icon'] : [])];
  const at = drawing ? 2 : job?.status === 'checking' ? 1 : 0;
  return (
    <div className="ai-working">
      <ol aria-label="Progress">
        {steps.map((s, i) => (
          <li key={s} data-state={i < at ? 'done' : i === at ? 'now' : 'next'}>
            <span className="ai-step" aria-hidden="true">
              {i < at ? (
                <Icon name="check" size={14} />
              ) : i === at ? (
                <i className="loading" />
              ) : null}
            </span>
            {s}
          </li>
        ))}
      </ol>
      <span className="sr-only" role="status">
        {steps[at]}…
      </span>
      <div className="ai-working-foot">
        <span className="hint">
          {secs}s ·{' '}
          {icon
            ? 'Usually about 10 seconds.'
            : `${fresh ? 'Usually under a minute.' : 'Usually about 15 seconds.'} You can leave this page.`}
        </span>
        <Button
          kind="quiet"
          disabled={!job || stopping}
          onClick={() => {
            setStopping(true);
            onStop();
          }}
        >
          {stopping ? 'Stopping…' : drawing ? 'Skip icon' : 'Stop'}
        </Button>
      </div>
    </div>
  );
}

export function Balance({ credits: c }: { credits: Credits }) {
  const low = c.today < c.left && c.today < c.day / 3;
  return (
    <span
      className="ai-balance"
      title={`${plural(c.left, 'credit')} left of ${c.month}. You can use ${c.day} a day. More arrive ${fullDate(c.renewsAt)}.`}
    >
      <Icon name="spark" size={13} />
      <b>{number.format(c.left)}</b> credits left
      {low && <span> · {number.format(c.today)} more today</span>}
    </span>
  );
}

const TIERS: Record<AssistTier, string> = { best: 'Best quality', standard: 'Faster' };

function spentText(s: AssistStatus) {
  const soon = timeLeft(Math.max(0, s.renewsAt - Date.now()));
  const c = s.credits;
  if (c) {
    if (s.share) return `You've used today's ${c.day} credits. You can make more in ${soon}.`;
    if (c.today < c.left || c.left >= c.day)
      return `AI building is resting for today. Try again in ${soon}.`;
    return `You've used this month's credits. ${c.month} more arrive on ${fullDate(c.renewsAt)}.`;
  }
  return `${s.share ? "You've used your share of today's AI budget." : "Today's AI budget is used up."} It renews in ${soon}.`;
}

function Confirm({ done }: { done: (s: AssistStatus) => void }) {
  const [on, setOn] = useState(false);
  const act = useAction();
  return (
    <div className="ai-confirm">
      <p className="muted">Making games with AI is for adults.</p>
      <Agree on={on} onChange={setOn}>
        I'm 18 or older
      </Agree>
      <Problem>{act.error}</Problem>
      <Button
        kind="primary"
        disabled={!on || act.busy}
        onClick={() => act.run(async () => done(await api<AssistStatus>('/assist/adult', {})))}
      >
        Continue
      </Button>
    </div>
  );
}

/** Where the player describes what they want. */
export function Composer({
  status,
  update,
  value,
  set,
  send,
  busy,
  fresh,
  icon,
  label,
  placeholder,
  action,
  ideas,
  box,
}: {
  status: AssistStatus;
  update: (s: AssistStatus) => void;
  value: string;
  set: (v: string) => void;
  send: (prompt: string, tier?: AssistTier) => void;
  busy: boolean;
  fresh?: boolean;
  /** Asks about the icon. An empty request asks for a new one, which `blank` names. */
  icon?: { blank: string; quiet?: boolean };
  label: string;
  placeholder: string;
  action: string;
  ideas?: { label: string; text: string }[];
  box: RefObject<HTMLTextAreaElement | null>;
}) {
  const [chosen, choose] = useState<AssistTier | null>(null);
  if (status.confirm) return <Confirm done={update} />;
  if (status.spent)
    return (
      <p className="ai-off" role="status">
        <Icon name="hourglass" />
        <span>{spentText(status)}</span>
      </p>
    );
  const tier = chosen ?? defaultTier(value, !!fresh);
  const price = (t: AssistTier) => {
    const o = status.tiers?.find((x) => x.tier === t);
    return o ? (fresh ? o.create : o.change) : 0;
  };
  const tiers = icon ? undefined : status.tiers;
  const about = icon ? status.icon : tiers && price(tier);
  const ready = !!value.trim() || !!icon;
  const go = () => {
    if (!ready || busy) return;
    send(value.trim(), tiers ? tier : undefined);
    choose(null);
  };
  return (
    <form
      className="ai-form"
      onSubmit={(e) => {
        e.preventDefault();
        go();
      }}
    >
      {ideas && !value && (
        <Chips
          label="Ideas"
          options={ideas.map((i) => ({ value: i.text, label: i.label }))}
          on={() => false}
          onToggle={(t) => {
            set(t);
            box.current?.focus();
          }}
        />
      )}
      <div className="ai-box">
        <textarea
          ref={box}
          rows={fresh ? 4 : 2}
          aria-label={label}
          placeholder={placeholder}
          maxLength={PROMPT_MAX}
          value={value}
          onChange={(e) => set(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
            // A description runs to several lines, so Enter alone starts a new one there.
            if (fresh && !(e.metaKey || e.ctrlKey)) return;
            e.preventDefault();
            go();
          }}
        />
        <div className="ai-box-foot">
          {tiers && (
            <Pick
              label="Quality"
              value={tier}
              onChange={choose}
              options={tiers.map((t) => ({ value: t.tier, label: TIERS[t.tier] }))}
            />
          )}
          {status.credits && !!about && (
            <span className="hint ai-price">about {plural(about, 'credit')}</span>
          )}
          <Button
            type="submit"
            kind={icon?.quiet && !value.trim() ? 'secondary' : 'primary'}
            disabled={!ready || busy}
          >
            {icon && !value.trim() ? icon.blank : action}
          </Button>
        </div>
      </div>
      <p className="ai-fine">
        {fresh
          ? 'Sends your description'
          : icon
            ? "Sends this game's name, description, and icon"
            : "Sends this game's code"}{' '}
        to an AI service.{' '}
        <a href="/privacy" target="_blank" rel="noopener">
          Privacy
        </a>
      </p>
    </form>
  );
}
