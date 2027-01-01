import { type ReactNode, useState } from 'react';
import {
  isJudged,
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
import { api, useLoad } from '../app/api';
import { ago, number, plural } from '../app/format';
import {
  Confirm,
  Empty,
  Excerpt,
  Fold,
  Glyph,
  Item,
  Items,
  Quote,
  Tag,
  Toolbar,
} from '../app/manage';
import { moderationPath, recount } from '../app/moderation';
import { setPicture } from '../app/pictures';
import { Link } from '../app/router';
import {
  Avatar,
  Button,
  type IconName,
  Load,
  Problem,
  Row,
  Rows,
  Section,
  Tabs,
  TextButton,
} from '../app/ui';
import { Entry } from '../boards/Entry';
import { formatValue, periodLabel } from '../boards/format';
import { boardsPage, playPath } from '../play/model';
import { AREAS } from './areas';
import { useWaiting } from './counts';
import { HIDES, verb } from './Safety';

const KIND: Record<TargetKind, string> = {
  game: 'Game',
  entry: 'Entry',
  player: 'Player',
  picture: 'Profile picture',
  ai: 'AI suggestion',
};
const ICON: Record<TargetKind, IconName> = {
  game: 'grid',
  entry: 'trophy',
  player: 'person',
  picture: 'person',
  ai: 'spark',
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

function About({
  s,
  also,
  end,
  actions,
  children,
}: {
  s: Subject;
  also?: string;
  end?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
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
  if (also) facts.push(also);
  const score =
    s.board && s.value !== undefined && !isJudged(s.board) ? formatValue(s.board, s.value) : null;
  return (
    <Item
      label={`${KIND[s.kind]}: ${s.title}`}
      icon={
        s.kind === 'player' ? (
          <Avatar name={s.title} player={s.player?.id} />
        ) : (
          <Glyph name={ICON[s.kind]} />
        )
      }
      title={s.title}
      to={to}
      facts={facts}
      end={
        (score || end) && (
          <>
            {score}
            {end}
          </>
        )
      }
      actions={actions}
    >
      {s.picture && (
        <img
          className="mod-picture"
          src={picturePath(s.picture)}
          alt={`What ${s.title} uploaded`}
        />
      )}
      {s.kind === 'picture' && s.hidden && !s.picture && (
        <p className="hint">They deleted this picture. Restoring lets them add a new one.</p>
      )}
      {s.entry !== undefined && (
        <Quote>
          <Entry entry={s.entry} format={s.board?.kind === 'votes' ? s.board.format : undefined} />
        </Quote>
      )}
      {s.suggestion && (
        <Quote>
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
          <Fold label="Full answer">
            <Excerpt>{s.suggestion.answer}</Excerpt>
          </Fold>
        </Quote>
      )}
      {children}
    </Item>
  );
}

type Act = (key: string, action: ModerationAction['action']) => Promise<void>;

function Case({ c, act }: { c: ReportCase; act: Act }) {
  const [all, setAll] = useState(false);
  const run = useAction();
  const { subject: s, reports, count } = c;
  const reasons = [...new Set(reports.map((r) => REASONS[r.reason]))];
  const shown = all ? reports : reports.slice(0, 1);
  const hides = s.hideable && !s.hidden;
  const dismiss = (
    <Button
      small
      kind={hides ? 'quiet' : 'secondary'}
      disabled={run.busy}
      onClick={() => run.run(() => act(s.key, 'dismiss'))}
    >
      {s.kind === 'ai' ? 'Mark reviewed' : s.held ? 'Put back' : 'Dismiss'}
    </Button>
  );
  return (
    <About
      s={s}
      also={s.held ? 'Held for review' : undefined}
      end={<Tag strong={count > 1}>{plural(count, 'report')}</Tag>}
      actions={
        hides ? (
          <Confirm
            icon="hidden"
            label={`${verb(s.kind)} ${s.kind}`}
            confirm={`Confirm ${verb(s.kind).toLowerCase()}`}
            note={HIDES[s.kind]}
            disabled={run.busy}
            error={run.error}
            run={() => act(s.key, 'hide')}
          >
            {dismiss}
          </Confirm>
        ) : (
          <>
            <Problem>{run.error}</Problem>
            <div className="actions">{dismiss}</div>
          </>
        )
      }
    >
      <div className="mod-why">
        <b>{reasons.join(', ')}</b>
        <ul>
          {shown.map((r, i) => (
            <li key={i}>
              {r.note && <p>{r.note}</p>}
              <small>
                {all && `${REASONS[r.reason]} · `}
                From <Who p={r.by} /> · {ago(r.at)}
              </small>
            </li>
          ))}
        </ul>
        {reports.length > 1 && !all && (
          <TextButton onClick={() => setAll(true)}>
            {count > reports.length ? `Show the newest ${reports.length}` : `Show all ${count}`}
          </TextButton>
        )}
      </div>
      {s.held && (
        <p className="hint">
          Players can't see this entry until you decide. Putting it back keeps later reports from
          holding it again.
        </p>
      )}
      {!s.hideable && !s.gone && (
        <p className="hint">{UNHIDEABLE[s.kind] ?? "This game can't be hidden here."}</p>
      )}
    </About>
  );
}

function Queue({ q, act }: { q: ModerationQueue; act: Act }) {
  const [tab, setTab] = useState<'open' | 'hidden'>('open');
  const run = useAction();
  return (
    <>
      <Toolbar>
        <Tabs
          segmented
          label="Queue"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'open', label: `Open (${q.cases.length})` },
            { id: 'hidden', label: `Hidden (${q.hidden.length})` },
          ]}
        />
      </Toolbar>
      {tab === 'open' ? (
        q.cases.length ? (
          <Items>
            {q.cases.map((c) => (
              <Case key={c.subject.key} c={c} act={act} />
            ))}
          </Items>
        ) : (
          <Empty title="No open reports.">You're all caught up.</Empty>
        )
      ) : (
        <>
          <Problem>{run.error}</Problem>
          {q.hidden.length ? (
            <Items>
              {q.hidden.map(({ subject: s, at, by }) => (
                <About
                  key={s.key}
                  s={s}
                  also={`${s.kind === 'picture' ? 'Removed' : 'Hidden'} ${ago(at)}${by ? ` by ${by.name}` : ''}`}
                  end={
                    <Button
                      small
                      disabled={run.busy}
                      onClick={() => run.run(() => act(s.key, 'restore'))}
                    >
                      Restore
                    </Button>
                  }
                />
              ))}
            </Items>
          ) : (
            <Empty icon="hidden" title="Nothing is hidden.">
              Hide a game or player from its page, or an entry from its leaderboard.
            </Empty>
          )}
        </>
      )}
    </>
  );
}

/** Work that waits in the other areas. */
function Elsewhere() {
  const waiting = useWaiting();
  const busy = AREAS.filter((a) => a.id !== 'reports' && waiting[a.id]);
  if (!busy.length) return null;
  return (
    <aside className="desk-elsewhere" aria-label="Also waiting">
      <Rows>
        {busy.map((a) => (
          <Row
            key={a.id}
            to={moderationPath(a.id)}
            icon={<Glyph name={a.icon} size={32} />}
            title={a.label}
            status={`${number.format(waiting[a.id]!)} waiting`}
            strong
          />
        ))}
      </Rows>
    </aside>
  );
}

export function Reports() {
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
    recount();
  };
  return (
    <>
      <Elsewhere />
      <section className="section" aria-label="Queue">
        <Load of={loaded}>{(q) => <Queue q={next ?? q} act={act} />}</Load>
      </section>
    </>
  );
}

export const Makers = () => (
  <Section title="Makers">
    <Rows>
      <Row
        to="/account/makers"
        icon={<Glyph name="people" />}
        title="Invite and manage makers"
        detail="Choose who can build and publish games"
      />
    </Rows>
  </Section>
);
