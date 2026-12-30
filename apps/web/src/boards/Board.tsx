import { Fragment, type ReactNode, useState } from 'react';
import {
  can,
  type GameDetail,
  type Leaderboard,
  profilePath,
  type Standing,
  signInPath,
  type VoteSheet,
} from 'zolvery/platform';
import type { Json, ManifestBoard } from 'zolvery/runtime';
import { api, useLoad, useSession } from '../app/api';
import { Link } from '../app/router';
import { Button, Icon, Load, Section, Tabs } from '../app/ui';
import {
  closes,
  describe,
  duration,
  entryText,
  formatValue,
  periodLabel,
  plural,
  shift,
  shownDay,
} from './format';

export const boardsPath = (slug: string) => `/games/${encodeURIComponent(slug)}/boards`;

/** The page with a game's full leaderboards. */
export function boardsPage(slug: string, board?: string, vote = false) {
  const q = new URLSearchParams();
  if (board) q.set('board', board);
  if (vote) q.set('vote', '1');
  return `/boards/${encodeURIComponent(slug)}${q.size ? `?${q}` : ''}`;
}

/** A strip above a game or a leaderboard. */
export const Strip = ({ children, end }: { children: ReactNode; end: ReactNode }) => (
  <div className="board-strip">
    <span>{children}</span>
    <b>{end}</b>
  </div>
);

/** Invites a guest to sign in and come back to `next`. */
export function SignIn({
  children,
  label = 'Sign in to compete',
  next = location.pathname + location.search,
}: {
  children: ReactNode;
  label?: string;
  next?: string;
}) {
  const { actor, signIn } = useSession();
  if (actor.id || !signIn) return null;
  return <Strip end={<Link to={signInPath(next)}>{label}</Link>}>{children}</Strip>;
}

const Entry = ({ entry }: { entry: Json | undefined }) => (
  <p className="board-entry">{entryText(entry ?? null)}</p>
);

/** Rows to draw, and where a gap falls before the viewer's neighborhood. */
function layout({ rows, me }: Leaderboard, limit: number, compact: boolean) {
  if (rows.length <= limit) return { rows, gap: -1 };
  const next = rows[limit];
  const gap = next.rank > limit + 1 ? limit : -1;
  const at = rows.findIndex((r) => r.player === me?.player);
  if (compact && at >= limit) {
    return { rows: [...rows.slice(0, limit), rows[at]], gap: gap >= 0 || at > limit ? limit : -1 };
  }
  return { rows, gap };
}

function Rows({
  data,
  limit,
  compact,
  hide,
}: {
  data: Leaderboard;
  limit: number;
  compact: boolean;
  hide?: (r: Standing) => void;
}) {
  const { rows, gap } = layout(data, limit, compact);
  const { board } = data;
  return (
    <ol className="board-rows" aria-label={board.title}>
      {rows.map((r, i) => {
        const mine = r.player === data.me?.player;
        return (
          <Fragment key={r.player}>
            {i === gap && (
              <li className="board-gap" aria-hidden="true">
                ···
              </li>
            )}
            <li className="board-row" aria-current={mine || undefined}>
              <div className="board-line">
                <span className="board-rank">{r.rank}</span>
                {mine ? (
                  <span className="board-name">You</span>
                ) : (
                  <Link className="board-name" to={profilePath(r.player)}>
                    {r.name}
                  </Link>
                )}
                {hide && (
                  <button
                    type="button"
                    className="board-link"
                    aria-label={`Hide ${r.name}`}
                    onClick={() => hide(r)}
                  >
                    Hide
                  </button>
                )}
                {board.kind === 'votes' && board.votes.tally === 'average' && (
                  <span className="board-count">{plural(r.votes ?? 0, 'vote')}</span>
                )}
                {r.time !== undefined && (
                  <span className="board-count" title="Time taken">
                    {duration(r.time)}
                  </span>
                )}
                <b>{formatValue(board, r.value)}</b>
              </div>
              {r.entry !== undefined && <Entry entry={r.entry} />}
            </li>
          </Fragment>
        );
      })}
    </ol>
  );
}

function Voting({
  path,
  game,
  version,
  changed,
}: {
  path: string;
  game: GameDetail;
  version: number;
  changed: () => void;
}) {
  const { actor } = useSession();
  const loaded = useLoad(`${path}/entries@${version}`, () => api<VoteSheet>(`${path}/entries`), {
    keep: true,
  });
  const [after, setAfter] = useState<{ from: VoteSheet; sheet: VoteSheet }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const allowed = can(actor, 'vote.cast', { hidden: game.hidden });

  return (
    <Load of={loaded}>
      {(from) => {
        const sheet = after?.from === from ? after.sheet : from;
        const { board } = sheet;
        if (board.kind !== 'votes') return null;
        if (!sheet.open) return <p className="board-note">Voting is closed.</p>;
        const [min, max] = board.votes.range;
        const cast = async (id: string, value: number) => {
          setBusy(true);
          setError(undefined);
          try {
            setAfter({ from, sheet: await api<VoteSheet>(`${path}/entries/${id}`, { value }) });
            changed();
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        };
        return (
          <div className="board-votes">
            {!allowed ? (
              <p className="board-note">Sign in to vote on these entries.</p>
            ) : (
              <p className="board-note" role="status">
                {sheet.left
                  ? `${plural(sheet.left, 'vote')} left`
                  : 'No votes left. You can still change one.'}
              </p>
            )}
            {error && (
              <p className="board-error" role="alert">
                {error}
              </p>
            )}
            {sheet.own !== null && (
              <div className="board-card" data-own>
                <small>Your entry</small>
                <Entry entry={sheet.own} />
              </div>
            )}
            {!sheet.entries.length && <p className="board-note">No entries to vote on yet.</p>}
            {sheet.entries.map((e, i) => (
              <div className="board-card" key={e.id}>
                <Entry entry={e.entry} />
                {allowed && (
                  <fieldset className="board-rate" aria-label={`Rate entry ${i + 1}`}>
                    {max - min > 9 ? (
                      <select
                        aria-label={`Rating for entry ${i + 1}`}
                        value={e.mine ?? ''}
                        disabled={busy || (e.mine === null && !sheet.left)}
                        onChange={(ev) => cast(e.id, Number(ev.target.value))}
                      >
                        <option value="" disabled>
                          Rate
                        </option>
                        {Array.from({ length: max - min + 1 }, (_, k) => (
                          <option key={k}>{min + k}</option>
                        ))}
                      </select>
                    ) : (
                      (min === 0 && max === 1
                        ? [1]
                        : Array.from({ length: max - min + 1 }, (_, k) => min + k)
                      ).map((v) => (
                        <button
                          key={v}
                          type="button"
                          aria-pressed={e.mine === v}
                          disabled={busy || (e.mine === null && !sheet.left)}
                          onClick={() => e.mine !== v && cast(e.id, v)}
                        >
                          {min === 0 && max === 1 ? (e.mine === v ? 'Voted' : 'Vote') : v}
                        </button>
                      ))
                    )}
                  </fieldset>
                )}
              </div>
            ))}
          </div>
        );
      }}
    </Load>
  );
}

function One({
  game,
  board,
  compact,
  version,
  vote,
  children,
}: {
  game: GameDetail;
  board: ManifestBoard;
  compact: boolean;
  version: number;
  vote: boolean;
  children?: (board: ManifestBoard) => ReactNode;
}) {
  const { actor, day: today } = useSession();
  const limit = compact ? 6 : 50;
  const [day, setDay] = useState(shownDay(board.period, today));
  const [tab, setTab] = useState<'vote' | 'ranks'>(vote ? 'vote' : 'ranks');
  const [voted, setVoted] = useState(0);
  const [hidden, setHidden] = useState<Standing>();
  const [error, setError] = useState<string>();
  const path = `${boardsPath(game.slug)}/${board.id}`;
  const url = `${path}?limit=${limit}${day ? `&day=${day}` : ''}`;
  const loaded = useLoad(`${url}@${version}.${voted}.${actor.id}`, () => api<Leaderboard>(url), {
    keep: true,
  });
  const data = loaded.status === 'ready' ? loaded.data : undefined;
  const votes = board.kind === 'votes';
  const voting = votes && tab === 'vote' && !day;
  const paged = !compact && ['day', 'week', 'month'].includes(board.period as string);

  const hide = async (r: Standing, on: boolean) => {
    setError(undefined);
    try {
      await api(`${path}/hide`, { player: r.player, hidden: on, day });
      setHidden(on ? r : undefined);
      loaded.retry();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const go = (by: 1 | -1) => {
    const next = shift(board.period, day ?? today, by);
    const back = by === 1 && shift(board.period, next, 1) > today;
    setHidden(undefined);
    setDay(back || next >= today ? undefined : next);
  };

  return (
    <Section title={describe(board)} aside={data && closes(data.endsAt)}>
      {paged && (
        <div className="board-pager">
          <Button kind="quiet" aria-label="Earlier" onClick={() => go(-1)}>
            <Icon name="back" />
          </Button>
          <span>{periodLabel(board.period, day ?? today, !day)}</span>
          <Button kind="quiet" aria-label="Later" disabled={!day} onClick={() => go(1)}>
            <Icon name="next" />
          </Button>
        </div>
      )}
      {votes && !day && (
        <Tabs
          label="Voting"
          tabs={[
            { id: 'ranks', label: 'Standings' },
            { id: 'vote', label: 'Vote' },
          ]}
          value={tab}
          onChange={setTab}
        />
      )}
      {error && (
        <p className="board-error" role="alert">
          {error}
        </p>
      )}
      {hidden && (
        <p className="board-note" role="status">
          Hid {hidden.name}.{' '}
          <button type="button" className="board-link" onClick={() => hide(hidden, false)}>
            Undo
          </button>
        </p>
      )}
      {voting ? (
        <Voting path={path} game={game} version={version} changed={() => setVoted((n) => n + 1)} />
      ) : (
        <Load of={loaded}>
          {(d) =>
            d.rows.length ? (
              <>
                <Rows
                  data={d}
                  limit={limit}
                  compact={compact}
                  hide={can(actor, 'moderate') ? (r) => hide(r, true) : undefined}
                />
                {!compact && <p className="board-total">{plural(d.total, 'player')}</p>}
              </>
            ) : (
              <div className="board-note">
                {d.period === null && typeof board.period === 'object'
                  ? `Starts ${periodLabel('day', board.period.from, false)}.`
                  : day
                    ? 'No results.'
                    : votes
                      ? 'No results yet. Entries appear once they have votes.'
                      : actor.id
                        ? 'No results yet. Finish a ranked game to be first.'
                        : 'No results yet.'}
                {votes && !day && d.period !== null && (
                  <div className="board-cta">
                    <Button onClick={() => setTab('vote')}>See entries</Button>
                  </div>
                )}
              </div>
            )
          }
        </Load>
      )}
      {children?.(board)}
    </Section>
  );
}

/**
 * Every leaderboard of a game. Raise `version` to reload. Changing `first`
 * selects that board.
 */
export function Boards({
  game,
  compact = false,
  version = 0,
  first,
  vote = false,
  children,
}: {
  game: GameDetail;
  compact?: boolean;
  version?: number;
  first?: string | null;
  vote?: boolean;
  children?: (board: ManifestBoard) => ReactNode;
}) {
  const { boards } = game.manifest;
  const [picked, setPicked] = useState({ from: first, id: first });
  const id = picked.from === first ? picked.id : first;
  const board = boards.find((b) => b.id === id) ?? boards[0];
  if (!board) return null;
  return (
    <div className="section boards">
      {boards.length > 1 ? (
        <Tabs
          label="Leaderboards"
          tabs={boards.map((b) => ({ id: b.id, label: b.title }))}
          value={board.id}
          onChange={(id) => setPicked({ from: first, id })}
        />
      ) : (
        <p className="board-title">{board.title}</p>
      )}
      <One
        key={board.id}
        game={game}
        board={board}
        compact={compact}
        version={version}
        vote={vote && board.id === first}
      >
        {children}
      </One>
    </div>
  );
}
