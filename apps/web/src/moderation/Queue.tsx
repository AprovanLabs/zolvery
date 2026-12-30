import { type ReactNode, useState } from 'react';
import {
  can,
  type ModerationAction,
  type ModerationQueue,
  type Person,
  profilePath,
  REASONS,
  type ReportCase,
  type Subject,
  type TargetKind,
} from 'zolvery/platform';
import { Problem, Shell, useAction } from '../account/parts';
import { ago } from '../app/actions';
import { api, useLoad, useSession } from '../app/api';
import { Slot } from '../app/registry';
import { Link } from '../app/router';
import { Button, ButtonLink, Load, Notice, Section, Tabs } from '../app/ui';
import { boardsPage } from '../boards/Board';
import { Entry } from '../boards/Entry';
import { formatValue, periodLabel, plural } from '../boards/format';
import { playPath } from '../play/model';
import { HIDES } from './Safety';

const KIND: Record<TargetKind, string> = { game: 'Game', entry: 'Entry', player: 'Player' };

const Who = ({ p }: { p: Person | null }) =>
  p ? (
    <Link className="mod-link" to={profilePath(p.id)}>
      {p.name}
    </Link>
  ) : (
    'a former player'
  );

function About({ s }: { s: Subject }) {
  const to =
    s.gone || !s.game
      ? s.kind === 'player' && s.player
        ? profilePath(s.player.id)
        : null
      : s.kind === 'entry'
        ? boardsPage(s.game.slug, s.board?.id)
        : playPath(s.game.slug);
  const facts: ReactNode[] = [KIND[s.kind]];
  if (s.kind === 'game' && s.player)
    facts.push(
      <>
        by <Who p={s.player} />
      </>,
    );
  if (s.kind === 'entry') {
    facts.push(
      s.example ? (
        'Example from the game'
      ) : (
        <>
          by <Who p={s.player} />
        </>
      ),
    );
    if (s.game)
      facts.push(
        <Link className="mod-link" to={playPath(s.game.slug)}>
          {s.game.name}
        </Link>,
      );
    if (s.board && s.day) facts.push(periodLabel(s.board.period, s.day, false));
  }
  if (s.gone) facts.push('No longer exists');
  return (
    <div className="mod-subject">
      <h3>
        {to ? <Link to={to}>{s.title}</Link> : s.title}
        {s.board && s.value !== undefined && <span>{formatValue(s.board, s.value)}</span>}
      </h3>
      <p>
        {facts.map((f, i) => (
          <span key={i}>
            {i > 0 && ' · '}
            {f}
          </span>
        ))}
      </p>
      {s.entry !== undefined && (
        <div className="mod-entry">
          <Entry entry={s.entry} format={s.board?.kind === 'votes' ? s.board.format : undefined} />
        </div>
      )}
    </div>
  );
}

type Act = (key: string, action: ModerationAction['action']) => Promise<void>;

function Case({ c, act }: { c: ReportCase; act: Act }) {
  const [asking, setAsking] = useState(false);
  const [all, setAll] = useState(false);
  const run = useAction();
  const { subject: s, reports, count } = c;
  const reasons = [...new Set(reports.map((r) => REASONS[r.reason]))];
  const shown = all ? reports : reports.slice(0, 1);
  const go = (a: ModerationAction['action']) => run.run(() => act(s.key, a));
  return (
    <li className="mod-case" aria-label={`${KIND[s.kind]}: ${s.title}`}>
      <About s={s} />
      <p className="mod-why">
        <b>{plural(count, 'report')}</b> · {reasons.join(', ')}
      </p>
      <ul className="mod-reports">
        {shown.map((r, i) => (
          <li key={i}>
            {r.note && <p>{r.note}</p>}
            <small>
              {all && `${REASONS[r.reason]} · `}
              <Who p={r.by} /> · {ago(r.at)}
            </small>
          </li>
        ))}
      </ul>
      {reports.length > 1 && !all && (
        <button type="button" className="mod-link mod-expand" onClick={() => setAll(true)}>
          {count > reports.length ? `Show the newest ${reports.length}` : `Show all ${count}`}
        </button>
      )}
      {!s.hideable && !s.gone && (
        <p className="acct-hint">
          {s.kind === 'player' ? "Moderators can't be hidden." : "This game can't be hidden here."}
        </p>
      )}
      {asking && <p className="mod-text">{HIDES[s.kind]}</p>}
      <Problem>{run.error}</Problem>
      <div className="acct-actions">
        {asking ? (
          <>
            <Button kind="primary" disabled={run.busy} onClick={() => go('hide')}>
              Confirm hide
            </Button>
            <Button kind="quiet" onClick={() => setAsking(false)}>
              Cancel
            </Button>
          </>
        ) : (
          <>
            {s.hideable && !s.hidden && (
              <Button disabled={run.busy} onClick={() => setAsking(true)}>
                Hide {s.kind}
              </Button>
            )}
            <Button kind="quiet" disabled={run.busy} onClick={() => go('dismiss')}>
              Dismiss
            </Button>
          </>
        )}
      </div>
    </li>
  );
}

function Queue({ q, act }: { q: ModerationQueue; act: Act }) {
  const [tab, setTab] = useState<'open' | 'hidden'>('open');
  const run = useAction();
  return (
    <>
      <Tabs
        label="Queue"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'open', label: `Reports (${q.cases.length})` },
          { id: 'hidden', label: `Hidden (${q.hidden.length})` },
        ]}
      />
      {tab === 'open' ? (
        q.cases.length ? (
          <ul className="mod-cases">
            {q.cases.map((c) => (
              <Case key={c.subject.key} c={c} act={act} />
            ))}
          </ul>
        ) : (
          <p className="acct-empty mod-empty">No open reports. You're all caught up.</p>
        )
      ) : (
        <>
          <Problem>{run.error}</Problem>
          {q.hidden.length ? (
            <ul className="mod-cases">
              {q.hidden.map(({ subject: s, at, by }) => (
                <li key={s.key} className="mod-case" aria-label={`${KIND[s.kind]}: ${s.title}`}>
                  <About s={s} />
                  <p className="acct-hint">
                    Hidden {ago(at)}
                    {by && ` by ${by.name}`}
                  </p>
                  <div className="acct-actions">
                    <Button
                      disabled={run.busy}
                      onClick={() => run.run(() => act(s.key, 'restore'))}
                    >
                      Restore
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="acct-empty mod-empty">
              Nothing is hidden. Hide a game or player from its page, or an entry from its
              leaderboard.
            </p>
          )}
        </>
      )}
    </>
  );
}

function Loaded() {
  const loaded = useLoad('queue', () => api<ModerationQueue>('/moderation'));
  const [next, setNext] = useState<ModerationQueue>();
  const act: Act = async (key, action) => {
    await api(`/moderation/${encodeURIComponent(key)}`, { action });
    setNext(await api<ModerationQueue>('/moderation'));
  };
  return (
    <>
      <h1 className="acct-title">Moderation</h1>
      <Section title="Queue">
        <Load of={loaded}>{(q) => <Queue q={next ?? q} act={act} />}</Load>
      </Section>
      <Slot name="moderation.section" props={{}} />
      <Section title="Makers">
        <div className="acct-links">
          <Link to="/account/makers" className="acct-link">
            Invite and manage makers <span aria-hidden="true">›</span>
          </Link>
        </div>
      </Section>
    </>
  );
}

export function QueuePage() {
  const { actor } = useSession();
  return (
    <Shell>
      {can(actor, 'moderate') ? (
        <Loaded />
      ) : (
        <Notice title="Moderators only" action={<ButtonLink to="/">See all games</ButtonLink>}>
          Only moderators can review reports.
        </Notice>
      )}
    </Shell>
  );
}
