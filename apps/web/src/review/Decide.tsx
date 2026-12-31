// The review queue and the decisions reviewers make.
import { type ReactNode, useState } from 'react';
import {
  CHECKLIST,
  type ChecklistItem,
  can,
  type Decision,
  type Delist,
  type ListingInfo,
  REVIEW_LIMITS,
  type ReviewDecision,
  type ReviewDetail,
  type ReviewQueue,
  reviewPath,
  type Submission,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import { ApiFailure, api, useApi, useSession } from '../app/api';
import { ago } from '../app/format';
import {
  Button,
  ButtonLink,
  Dialog,
  GameIcon,
  Load,
  Notice,
  Page,
  Problem,
  Row,
  RowLink,
  Rows,
  Section,
  Tabs,
} from '../app/ui';
import { STATUS, subject } from './model';

const kindOf = (s: Submission) =>
  s.kind === 'content'
    ? 'Daily content'
    : s.update
      ? `Update to ${subject(s).toLowerCase()}`
      : 'New game';

function List({ list }: { list: Submission[] }) {
  return (
    <Rows>
      {list.map((s) => (
        <Row
          key={s.id}
          to={reviewPath(s.id)}
          icon={<GameIcon src={s.icon} name={s.name} />}
          title={s.name}
          detail={`${kindOf(s)} · ${s.author.name} · ${ago(s.decidedAt ?? s.submittedAt)}`}
          status={s.status === 'open' ? 'Review' : STATUS[s.status]}
          strong={s.status === 'open'}
        />
      ))}
    </Rows>
  );
}

const Empty = () => <p className="muted">No games are waiting for review.</p>;

/** Open submissions at the top of the moderation page. */
export function Queue() {
  const q = useApi<ReviewQueue>('/review');
  return (
    <Section
      title="Games to review"
      aside={q.status === 'ready' && q.data.open.length ? q.data.open.length : undefined}
    >
      <Load of={q}>
        {(d) => (
          <>
            {d.open.length ? <List list={d.open} /> : <Empty />}
            {d.recent.length > 0 && <RowLink to="/review">All reviews</RowLink>}
          </>
        )}
      </Load>
    </Section>
  );
}

export function ReviewersOnly({ children }: { children: ReactNode }) {
  const { actor } = useSession();
  if (can(actor, 'moderate')) return children;
  return (
    <Notice title="Moderators only" action={<ButtonLink to="/">See all games</ButtonLink>}>
      Only moderators can review games.
    </Notice>
  );
}

export function QueuePage() {
  return (
    <Page narrow back={{ to: '/moderation', label: 'Moderation' }}>
      <main className="column">
        <ReviewersOnly>
          <h1 className="heading">Reviews</h1>
          <All />
        </ReviewersOnly>
      </main>
    </Page>
  );
}

function All() {
  const q = useApi<ReviewQueue>('/review');
  const [tab, setTab] = useState<'open' | 'recent'>('open');
  return (
    <Load of={q}>
      {(d) => (
        <>
          <Tabs
            label="Reviews"
            value={tab}
            onChange={setTab}
            tabs={[
              { id: 'open', label: `Waiting (${d.open.length})` },
              { id: 'recent', label: 'Decided' },
            ]}
          />
          {d[tab].length ? (
            <List list={d[tab]} />
          ) : tab === 'open' ? (
            <Empty />
          ) : (
            <p className="muted">Nothing decided yet.</p>
          )}
        </>
      )}
    </Load>
  );
}

const ITEMS = Object.keys(CHECKLIST) as ChecklistItem[];

export function Decide({
  r,
  listing,
  done,
}: {
  r: ReviewDetail;
  listing?: ListingInfo;
  done: () => void;
}) {
  const [checked, setChecked] = useState<ChecklistItem[]>([]);
  const [reply, setReply] = useState('');
  const { busy, error, setError, run } = useAction();
  const game = r.kind === 'game';
  const ready = !game || checked.length === ITEMS.length;
  const decide = (decision: Decision) => {
    if (decision !== 'approved' && !reply.trim())
      return setError('Tell the maker why in the note.');
    const body: ReviewDecision = {
      decision,
      reply,
      checked,
      stamp: r.stamp,
      seen: listing?.proposed ?? null,
    };
    void run(async () => {
      try {
        await api(`/review/${encodeURIComponent(r.id)}`, body);
      } catch (e) {
        // Shows whatever changed meanwhile.
        if (e instanceof ApiFailure && e.status === 409) done();
        throw e;
      }
      done();
    });
  };
  return (
    <div className="rv-group">
      {game && (
        <fieldset className="rv-checklist">
          <legend className="sr-only">Checklist</legend>
          {ITEMS.map((k) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={checked.includes(k)}
                onChange={(e) =>
                  setChecked(e.target.checked ? [...checked, k] : checked.filter((x) => x !== k))
                }
              />
              {CHECKLIST[k]}
            </label>
          ))}
        </fieldset>
      )}
      <label className="field">
        <span>Note to {r.author.name}</span>
        <textarea
          rows={2}
          value={reply}
          maxLength={REVIEW_LIMITS.note}
          placeholder="Required unless you approve"
          onChange={(e) => {
            setReply(e.target.value);
            setError(null);
          }}
        />
      </label>
      <Problem>{error}</Problem>
      <Button kind="primary" disabled={busy || !ready} onClick={() => decide('approved')}>
        {!game ? 'Approve content' : r.listed ? `Approve version ${r.number}` : 'Approve and list'}
      </Button>
      <div className="actions">
        <Button disabled={busy} onClick={() => decide('changes')}>
          Request changes
        </Button>
        <Button kind="quiet" disabled={busy} onClick={() => decide('declined')}>
          Decline
        </Button>
      </div>
      {r.detail.unlisted && (
        <p className="hint">This game is unlisted and stays so until a moderator relists it.</p>
      )}
      {game && !r.listed && (
        <p className="hint">Listing clears leaderboards from private testing.</p>
      )}
    </div>
  );
}

export function DelistDialog({
  slug,
  name,
  onClose,
  done,
}: {
  slug: string;
  name: string;
  onClose: () => void;
  done: () => void;
}) {
  const [reply, setReply] = useState('');
  const { busy, error, run } = useAction();
  return (
    <Dialog title={`Delist ${name}?`} onClose={onClose}>
      <p className="muted">
        The game leaves the public catalog and becomes private to its maker and invited players.
        Every version needs review again. To stop abuse, hide it instead.
      </p>
      <form
        className="rv-group"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const body: Delist = { reply };
            await api(`/games/${encodeURIComponent(slug)}/delist`, body);
            done();
          });
        }}
      >
        <label className="field">
          <span>Reason for the maker</span>
          <textarea
            rows={3}
            required
            value={reply}
            maxLength={REVIEW_LIMITS.note}
            onChange={(e) => setReply(e.target.value)}
          />
        </label>
        <Problem>{error}</Problem>
        <Button kind="primary" type="submit" disabled={busy || !reply.trim()}>
          Delist game
        </Button>
      </form>
    </Dialog>
  );
}
