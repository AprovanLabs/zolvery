// Starting a new game from a description.
import { type ReactNode, useRef, useState } from 'react';
import { AI_CREDITS, type AssistCreate, type AssistJob, type AssistStatus } from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, useLoad, useSession } from '../app/api';
import { Slot } from '../app/registry';
import { navigate } from '../app/router';
import { Icon, Notice, Problem, Spinner } from '../app/ui';
import {
  Balance,
  Composer,
  cancel,
  Flag,
  running,
  usePoll,
  useStatus,
  Why,
  Working,
} from './parts';
import { assistStatus, forgetStatus } from './status';

const IDEAS = [
  {
    label: 'Daily puzzle',
    text: 'A cozy daily puzzle where I slide garden tiles to connect a stream from the spring to the pond in as few moves as I can.',
  },
  {
    label: 'Card game',
    text: 'A quick card game for two to four players where matching suits builds a combo and face cards have special powers.',
  },
  {
    label: 'Hidden traitor',
    text: 'A social deduction game for five to seven players on a museum heist. One player is secretly working for the police and tries to make three jobs fail.',
  },
  {
    label: 'Strategy duel',
    text: 'A two-player strategy game on a small board where we race to carry lanterns home and can block each other’s paths.',
  },
  {
    label: 'Word game',
    text: 'A daily word game where I build words from seven letter tiles and longer words score more.',
  },
];

function Builder({
  status,
  update,
  recheck,
}: {
  status: AssistStatus;
  update: (s: AssistStatus) => void;
  recheck: () => void;
}) {
  const [job, setJob] = useState<AssistJob | null>(status.creating ?? null);
  const [prompt, setPrompt] = useState(status.creating?.prompt ?? '');
  const act = useAction();
  const box = useRef<HTMLTextAreaElement>(null);

  usePoll(
    running(job) ? job!.id : null,
    (j) => {
      if (running(j)) return setJob(j);
      forgetStatus();
      if (j.accepted) return navigate(`/make/${j.game}?view=game`);
      setJob(j.discarded ? null : j);
      recheck();
    },
    (error) => {
      setJob(null);
      act.setError(error);
    },
  );

  const send = (text: string, tier?: AssistCreate['tier']) =>
    act.run(async () => {
      setJob(null);
      try {
        setJob(
          await api<AssistJob>('/assist/games', { prompt: text, tier } satisfies AssistCreate),
        );
        forgetStatus();
      } finally {
        recheck();
      }
    });
  const busy = act.busy || running(job);

  return (
    <section className="ai-start" aria-labelledby="ai-start-title">
      <div className="ai-start-head">
        <h2 id="ai-start-title" className="heading">
          Describe a game
        </h2>
        {status.credits && <Balance credits={status.credits} />}
      </div>
      <p className="muted">
        Tell us what you want to play. AI builds it, and you can keep changing it from there.
      </p>
      {busy ? (
        <div className="card ai-building">
          <p className="ai-asked">{job?.prompt ?? prompt}</p>
          <Working job={job} fresh onStop={() => job && void cancel(job.id).catch(() => {})} />
        </div>
      ) : (
        <>
          {job && (
            <div className="ai-failed">
              <div>
                <p className="problem" role="alert">
                  {job.error ?? 'Something went wrong. Try again.'}
                </p>
                <Flag job={job} drop={() => setJob(null)} />
              </div>
              {job.credits === 0 && <p className="hint">No credits were used.</p>}
              <Why job={job} />
            </div>
          )}
          <Problem>{act.error}</Problem>
          <Composer
            status={status}
            update={update}
            value={prompt}
            set={setPrompt}
            send={send}
            busy={act.busy}
            fresh
            label="Describe your game"
            placeholder="A daily puzzle about…"
            action="Build game"
            ideas={IDEAS}
            box={box}
          />
        </>
      )}
    </section>
  );
}

export function Start() {
  const { status, update, recheck } = useStatus();
  if (status?.setup)
    return (
      <section className="card ai-setup">
        <h3>
          <Icon name="spark" /> AI game building is off
        </h3>
        <p className="muted">
          Set <code>OPENROUTER_API_KEY</code> on the server and restart it to describe games here
          and change them with AI. Only moderators see this.
        </p>
      </section>
    );
  return status?.enabled ? <Builder status={status} update={update} recheck={recheck} /> : null;
}

/** Tells a player without access how to get it. */
export function Offer({ otherwise }: { otherwise: ReactNode }) {
  const { actor } = useSession();
  const s = useLoad(`${actor.id}:${actor.plan ?? ''}`, () => assistStatus(actor));
  if (s.status === 'loading') return <Spinner />;
  if (s.status === 'error' || !s.data.offer) return otherwise;
  return (
    <Notice title="Make your own games with AI">
      Describe a game, play it a minute later, and change anything you like. You get{' '}
      {AI_CREDITS.month} credits a month. <Slot name="upgrade" props={{ action: 'ai.credits' }} />
    </Notice>
  );
}
