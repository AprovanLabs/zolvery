import { type ReactNode, useState } from 'react';
import {
  can,
  type ModerationAction,
  type ModerationQueue,
  type Person,
  picturePath,
  profilePath,
  REASONS,
  type ReportCase,
  type Subject,
  type TargetKind,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, useLoad, useSession } from '../app/api';
import { ago, plural } from '../app/format';
import { setPicture } from '../app/pictures';
import { Slot } from '../app/registry';
import { Link } from '../app/router';
import {
  Button,
  ButtonLink,
  Load,
  Notice,
  Page,
  Problem,
  RowLink,
  Section,
  Tabs,
  TextButton,
} from '../app/ui';
import { Entry } from '../boards/Entry';
import { formatValue, periodLabel } from '../boards/format';
import { boardsPage, playPath } from '../play/model';
import { HIDES, verb } from './Safety';

const KIND: Record<TargetKind, string> = {
  game: 'Game',
  entry: 'Entry',
  player: 'Player',
  picture: 'Profile picture',
  ai: 'AI suggestion',
};
const UNHIDEABLE: Partial<Record<TargetKind, string>> = {
  player: "Moderators can't be hidden.",
  ai: 'Only the maker who asked saw this suggestion. To pause AI help for makers, set its daily cap to $0. Hiding a subscriber stops their AI credits.',
};

const Who = ({ p }: { p: Person | null }) =>
  p ? (
    <Link className="text-link" to={profilePath(p.id)}>
      {p.name}
    </Link>
  ) : (
    'a former player'
  );

function About({ s }: { s: Subject }) {
  const to =
    s.gone || !s.game
      ? (s.kind === 'player' || s.kind === 'picture') && s.player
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
        <Link className="text-link" to={playPath(s.game.slug)}>
          {s.game.name}
        </Link>,
      );
    if (s.board && s.day) facts.push(periodLabel(s.board.period, s.day, false));
  }
  if (s.suggestion) facts.push(s.suggestion.model);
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
      {s.picture && (
        <img
          className="mod-picture"
          src={picturePath(s.picture)}
          alt={`What ${s.title} uploaded`}
        />
      )}
      {s.kind === 'picture' && s.hidden && !s.picture && (
        <p>They deleted this picture. Restoring lets them add a new one.</p>
      )}
      {s.entry !== undefined && (
        <div className="mod-entry">
          <Entry entry={s.entry} format={s.board?.kind === 'votes' ? s.board.format : undefined} />
        </div>
      )}
      {s.suggestion && (
        <div className="mod-entry mod-ai">
          <p>
            <b>Asked:</b> {s.suggestion.prompt}
          </p>
          {s.suggestion.summary && (
            <p>
              <b>Answered:</b> {s.suggestion.summary}
            </p>
          )}
          {s.suggestion.icon && (
            <img
              className="mod-ai-icon"
              src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(s.suggestion.icon)}`}
              width={96}
              height={96}
              alt="The icon AI drew"
            />
          )}
          <details>
            <summary>Full answer</summary>
            <pre>{s.suggestion.answer}</pre>
          </details>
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
    <li className="card mod-case" aria-label={`${KIND[s.kind]}: ${s.title}`}>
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
        <TextButton onClick={() => setAll(true)}>
          {count > reports.length ? `Show the newest ${reports.length}` : `Show all ${count}`}
        </TextButton>
      )}
      {!s.hideable && !s.gone && (
        <p className="hint">{UNHIDEABLE[s.kind] ?? "This game can't be hidden here."}</p>
      )}
      {asking && <p className="muted mod-text">{HIDES[s.kind]}</p>}
      <Problem>{run.error}</Problem>
      <div className="actions">
        {asking ? (
          <>
            <Button kind="primary" disabled={run.busy} onClick={() => go('hide')}>
              Confirm {verb(s.kind).toLowerCase()}
            </Button>
            <Button kind="quiet" onClick={() => setAsking(false)}>
              Cancel
            </Button>
          </>
        ) : (
          <>
            {s.hideable && !s.hidden && (
              <Button disabled={run.busy} onClick={() => setAsking(true)}>
                {verb(s.kind)} {s.kind}
              </Button>
            )}
            <Button kind="quiet" disabled={run.busy} onClick={() => go('dismiss')}>
              {s.kind === 'ai' ? 'Mark reviewed' : 'Dismiss'}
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
          <p className="muted mod-empty">No open reports. You're all caught up.</p>
        )
      ) : (
        <>
          <Problem>{run.error}</Problem>
          {q.hidden.length ? (
            <ul className="mod-cases">
              {q.hidden.map(({ subject: s, at, by }) => (
                <li
                  key={s.key}
                  className="card mod-case"
                  aria-label={`${KIND[s.kind]}: ${s.title}`}
                >
                  <About s={s} />
                  <p className="hint">
                    {s.kind === 'picture' ? 'Removed' : 'Hidden'} {ago(at)}
                    {by && ` by ${by.name}`}
                  </p>
                  <div className="actions">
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
            <p className="muted mod-empty">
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
    const q = next ?? (loaded.status === 'ready' ? loaded.data : undefined);
    const s = [...(q?.cases ?? []), ...(q?.hidden ?? [])].find(
      (i) => i.subject.key === key,
    )?.subject;
    if (s?.kind === 'picture' && s.player) setPicture(s.player.id);
    setNext(await api<ModerationQueue>('/moderation'));
  };
  return (
    <>
      <h1 className="heading">Moderation</h1>
      <Slot name="moderation.queue" props={{}} />
      <section className="section mod-queue" aria-label="Queue">
        <Load of={loaded}>{(q) => <Queue q={next ?? q} act={act} />}</Load>
      </section>
      <Slot name="moderation.section" props={{}} />
      <Section title="Makers">
        <RowLink to="/account/makers">Invite and manage makers</RowLink>
      </Section>
    </>
  );
}

export function QueuePage() {
  const { actor } = useSession();
  return (
    <Page narrow>
      <main className="column">
        {can(actor, 'moderate') ? (
          <Loaded />
        ) : (
          <Notice title="Moderators only" action={<ButtonLink to="/">See all games</ButtonLink>}>
            Only moderators can review reports.
          </Notice>
        )}
      </main>
    </Page>
  );
}
