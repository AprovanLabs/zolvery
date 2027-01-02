// Entries screening held for a moderator.
import { useState } from 'react';
import {
  CONCERNS,
  type DirectAction,
  type HeldEntry,
  HOLD_REASONS,
  isJudged,
  profilePath,
  type ScreeningDecision,
  type ScreeningQueue,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, useLoad } from '../app/api';
import { ago, plural } from '../app/format';
import {
  Confirm,
  Excerpt,
  Fold,
  Item,
  Items,
  Quote,
  Specs,
  Stack,
  Tag,
  Toolbar,
  useSaid,
  Warning,
} from '../app/manage';
import { moderationPath, recount } from '../app/moderation';
import { Link } from '../app/router';
import { Avatar, Button, Load, Problem, Section } from '../app/ui';
import { Entry } from '../boards/Entry';
import { until } from '../boards/format';
import { Prompt } from '../boards/Judging';
import { HIDES } from '../moderation/Safety';
import { playPath } from '../play/model';
import './screening.css';

type Action = ScreeningDecision['action'];
const entries = (n: number) => plural(n, 'entry', 'entries');
const loadQueue = () => api<ScreeningQueue>('/screening');
const send = (id: string, action: Action) =>
  api(`/screening/${encodeURIComponent(id)}`, { action } satisfies ScreeningDecision);

const closed = (e: HeldEntry) => e.closes !== null && e.closes <= Date.now();
const closes = (e: HeldEntry) => {
  if (e.closes === null) return null;
  const what = isJudged(e.board) ? 'Judging' : 'Voting';
  return closed(e) ? `${what} has closed` : `${what} closes ${until(e.closes)}`;
};
const short = (label: string) => {
  const s = label.replace(/^Possible /, '');
  return s[0].toUpperCase() + s.slice(1);
};

function Held({
  e,
  decide,
  hidePlayer,
}: {
  e: HeldEntry;
  decide: (e: HeldEntry, action: 'allow' | 'remove') => Promise<void>;
  hidePlayer: (e: HeldEntry) => Promise<void>;
}) {
  const act = useAction();
  const [first, ...more] = e.reasons;
  const scores = CONCERNS.filter((c) => e.scores[c] !== undefined).sort(
    (a, b) => e.scores[b]! - e.scores[a]!,
  );
  const gentle = e.reasons.includes('selfharm') && !e.reasons.includes('minors');
  const only = gentle && !more.length;
  const actions = (
    <>
      <Button
        small
        kind="primary"
        disabled={act.busy}
        onClick={() => act.run(() => decide(e, 'allow'))}
      >
        Allow
      </Button>
      <Button small disabled={act.busy} onClick={() => act.run(() => decide(e, 'remove'))}>
        Remove
      </Button>
    </>
  );
  return (
    <Item
      article
      label={`Held entry by ${e.author} in ${e.name}`}
      icon={<Avatar name={e.author} player={e.player} />}
      title={HOLD_REASONS[first] ?? 'Held for review'}
      facts={[
        <>
          by{' '}
          <Link className="text-link" to={profilePath(e.player)}>
            {e.author}
          </Link>
        </>,
        <Link className="text-link" to={playPath(e.game)}>
          {e.name}
        </Link>,
        ago(e.at),
        closes(e),
        e.removed > 0 && `${entries(e.removed)} removed before`,
      ]}
      end={e.urgent && <Tag strong>Urgent</Tag>}
      about={more.length > 0 && `Also: ${more.map((r) => HOLD_REASONS[r] ?? r).join(', ')}.`}
      actions={
        only ? (
          <>
            <Problem>{act.error}</Problem>
            <div className="actions">{actions}</div>
          </>
        ) : (
          <Confirm
            label="Remove and hide player"
            confirm="Hide player"
            kind="quiet"
            disabled={act.busy}
            error={act.error}
            note={HIDES.player}
            run={() => hidePlayer(e)}
            before={actions}
          />
        )
      }
    >
      {e.prompt != null && (
        <div className="held-prompt">
          <span>Prompt</span>
          <Prompt prompt={e.prompt} compact />
        </div>
      )}
      <Quote>
        <Entry entry={e.entry} format={e.board.format} whole calm />
      </Quote>
      {e.secret && (
        <Fold label="Text the game keeps back" open>
          <Excerpt>{e.secret}</Excerpt>
        </Fold>
      )}
      {gentle && (
        <p className="hint">
          The author is shown where to find support. Removing the entry is usually enough.
        </p>
      )}
      {e.reasons.includes('minors') && (
        <p className="hint">
          Report apparent child sexual abuse material to{' '}
          <a
            className="text-link"
            href="https://report.cybertip.org/"
            target="_blank"
            rel="noopener noreferrer"
          >
            NCMEC's CyberTipline
          </a>
          . The author can withdraw this entry while it waits here.
        </p>
      )}
      {scores.length > 0 && (
        <Fold label="Scores">
          <Specs
            of={[
              ...scores.slice(0, 5).map((c) => ({
                label: short(HOLD_REASONS[c]),
                value: `${Math.round(e.scores[c]! * 100)}%`,
              })),
              { label: 'Model', value: e.model },
            ]}
          />
        </Fold>
      )}
    </Item>
  );
}

function Desk({ first }: { first: ScreeningQueue }) {
  const [q, setQ] = useState(first);
  const { say, toast } = useSaid();
  const undo = useAction();
  const refresh = async () => {
    recount();
    setQ(await loadQueue());
  };
  const decide = async (e: HeldEntry, action: 'allow' | 'remove') => {
    undo.setError(null);
    try {
      await send(e.id, action);
    } catch (err) {
      refresh().catch(() => {});
      throw err;
    }
    setQ((now) => ({
      ...now,
      held: now.held.filter((x) => x.id !== e.id),
      total: now.total - 1,
    }));
    say(
      action === 'remove'
        ? 'Entry removed'
        : closed(e)
          ? 'Entry added to results'
          : 'Entry allowed',
      () =>
        void undo.run(async () => {
          await send(e.id, 'undo');
          await refresh();
        }),
    );
    await refresh().catch(() => {});
  };
  const hidePlayer = async (e: HeldEntry) => {
    await send(e.id, 'remove');
    const body: DirectAction = { target: { kind: 'player', player: e.player }, hidden: true };
    try {
      await api('/moderation/act', body);
      say(`${e.author} is hidden`);
    } catch {
      undo.setError(`The entry was removed, but ${e.author} couldn't be hidden`);
    }
    await refresh().catch(() => {});
  };
  const open = q.held.filter((e) => e.urgent || !closed(e));
  const late = q.held.filter((e) => !open.includes(e));
  const list = (label: string, of: HeldEntry[]) => (
    <Items label={label}>
      {of.map((e) => (
        <Held key={e.id} e={e} decide={decide} hidePlayer={hidePlayer} />
      ))}
    </Items>
  );
  return (
    <Stack>
      {q.pending > 0 &&
        (q.stalled ? (
          <Warning title={`${entries(q.pending)} waiting to be checked`}>
            {q.stalled === 'budget' ? (
              <>
                Today's screening budget is spent. Entries stay hidden until tomorrow, or until you{' '}
                <Link className="text-link" to={moderationPath('settings')}>
                  raise the cap
                </Link>
                .
              </>
            ) : (
              "The AI service isn't answering. Entries stay hidden and are tried again automatically."
            )}
          </Warning>
        ) : (
          <p className="hint">{entries(q.pending)} waiting to be checked.</p>
        ))}
      <Problem>{undo.error}</Problem>
      {q.held.length ? (
        <>
          <Toolbar>
            <p className="hint">
              Screening held these entries. Other players see them only after you allow them.
            </p>
          </Toolbar>
          {open.length > 0 && list('Held entries', open)}
          {late.length > 0 && (
            <Fold label={`${entries(late.length)} from closed rounds`} open={!open.length}>
              {list('Held entries from closed rounds', late)}
            </Fold>
          )}
          {q.total > q.held.length && (
            <p className="hint">
              Showing {q.held.length} of {q.total}. More appear as you decide.
            </p>
          )}
        </>
      ) : (
        <p className="muted">No entries held. Entries that screening holds wait here for you.</p>
      )}
      {toast}
    </Stack>
  );
}

export function Queue() {
  const loaded = useLoad('screening', loadQueue);
  if (loaded.status === 'loading') return null;
  if (loaded.status === 'ready' && !loaded.data.on && !loaded.data.total && !loaded.data.pending)
    return null;
  return (
    <Section title="Held entries">
      <Load of={loaded}>{(q) => <Desk first={q} />}</Load>
    </Section>
  );
}
