// What starting a game and changing one have in common.
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import {
  type AssistJob,
  type AssistStatus,
  type AssistTier,
  type Credits,
  can,
  defaultTier,
  PROMPT_MAX,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import { ApiFailure, api, explain, unreachable, useLoad, useSession } from '../app/api';
import { fullDate, number, plural, timeLeft } from '../app/format';
import { Slot } from '../app/registry';
import { Button, Chips, Icon, Pick, Problem } from '../app/ui';
import { Report } from '../editor/Panels';
import { Agree } from '../terms';
import { assistStatus, forgetStatus } from './status';
import './assist.css';

const POLL_MS = 1000;
export const running = (j: AssistJob | null | undefined) =>
  j?.status === 'thinking' || j?.status === 'checking';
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
  onStop,
}: {
  job: AssistJob | null;
  fresh?: boolean;
  onStop: () => void;
}) {
  const [now, setNow] = useState(Date.now);
  const [stopping, setStopping] = useState(false);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const secs = job ? Math.max(0, Math.floor((now - job.at) / 1000)) : 0;
  const checking = job?.status === 'checking';
  const steps = fresh
    ? ['Designing your game', 'Testing that it plays', 'Ready to play']
    : ['Making the change', 'Testing that it plays'];
  const at = checking ? 1 : 0;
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
          {secs}s · {fresh ? 'Usually under a minute.' : 'Usually about 15 seconds.'} You can leave
          this page.
        </span>
        <Button
          kind="quiet"
          disabled={!job || stopping}
          onClick={() => {
            setStopping(true);
            onStop();
          }}
        >
          {stopping ? 'Stopping…' : 'Stop'}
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
  const go = () => {
    const text = value.trim();
    if (!text || busy) return;
    send(text, status.tiers ? tier : undefined);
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
          {status.tiers && (
            <Pick
              label="Quality"
              value={tier}
              onChange={choose}
              options={status.tiers.map((t) => ({ value: t.tier, label: TIERS[t.tier] }))}
            />
          )}
          {status.credits && status.tiers && (
            <span className="hint ai-price">about {plural(price(tier), 'credit')}</span>
          )}
          <Button type="submit" kind="primary" disabled={!value.trim() || busy}>
            {action}
          </Button>
        </div>
      </div>
      <p className="ai-fine">
        {fresh ? 'Sends your description' : "Sends this game's code"} to an AI service.{' '}
        <a href="/privacy" target="_blank" rel="noopener">
          Privacy
        </a>
      </p>
    </form>
  );
}
