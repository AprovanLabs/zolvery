import { type CSSProperties, Fragment, type ReactNode, useState } from 'react';
import {
  type GameDetail,
  hasAccount,
  isJudged,
  isPublic,
  isTopPlace,
  type Leaderboard,
  lastRound,
  ordinal,
  placesShown,
  profilePath,
  roundNow,
  type Standing,
  signInPath,
  splitOf,
} from 'zolvery/platform';
import { type ManifestBoard, periodKey, type VoteManifest } from 'zolvery/runtime';
import { useAction } from '../app/actions';
import { api, useLoad, useSession } from '../app/api';
import { plural } from '../app/format';
import { Slot } from '../app/registry';
import { Link } from '../app/router';
import {
  Avatar,
  Button,
  ButtonLink,
  Icon,
  Load,
  Notice,
  Problem,
  Strip,
  Tabs,
  TextButton,
} from '../app/ui';
import { playPath } from '../play/model';
import { Entry } from './Entry';
import {
  cheer,
  closes,
  describe,
  duration,
  emptiness,
  formatValue,
  JUDGING,
  kindNote,
  periodLabel,
  resultOf,
  roundLabel,
  shift,
  shownDay,
  until,
} from './format';
import { Prompt } from './Judging';
import { announce, useChanges } from './shared';
import { SharePlace, TopLine } from './TopPlace';
import { Voting } from './Voting';

export const boardsPath = (slug: string) => `/games/${encodeURIComponent(slug)}/boards`;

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
  if (hasAccount(actor) || !signIn) return null;
  return (
    <Strip
      end={
        <Link className="text-link" to={signInPath(next)}>
          {label}
        </Link>
      }
    >
      {children}
    </Strip>
  );
}

const listed = (d: Leaderboard) => (d.round?.rest ? [...d.rows, ...d.round.rest] : d.rows);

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

/** Why the match on screen doesn't count, and a way to one that does. */
export interface BoardNote {
  text: string;
  action?: { label: string; run: () => void };
}

/** An empty podium, drawn over the words of a board without results. */
const Podium = () => (
  <svg className="board-podium" width="112" height="76" viewBox="0 0 112 76" aria-hidden="true">
    <path className="board-podium-side" d="M14 74V50a6 6 0 0 1 6-6h22v30Z" />
    <path className="board-podium-side" d="M70 74V54h22a6 6 0 0 1 6 6v14Z" />
    <path className="board-podium-top" d="M42 74V36a6 6 0 0 1 6-6h16a6 6 0 0 1 6 6v38Z" />
    <path className="board-podium-floor" d="M4 74h104" />
    <text x="56" y="56">
      1
    </text>
    <text x="28" y="64">
      2
    </text>
    <text x="84" y="68">
      3
    </text>
    <path
      className="board-podium-star"
      d="m56 4 3.1 6.4 7 1-5.1 4.9 1.2 7L56 20l-6.2 3.3 1.2-7-5.1-4.9 7-1Z"
    />
  </svg>
);

function Rows({
  data,
  limit,
  compact,
  honored,
  extra,
}: {
  data: Leaderboard;
  limit: number;
  compact: boolean;
  /** The player whose place is being celebrated. */
  honored?: string;
  extra: (r: Standing, i: number) => ReactNode;
}) {
  const { board } = data;
  const judged: boolean = isJudged(board);
  const { rows, gap } = judged ? { rows: data.rows, gap: -1 } : layout(data, limit, compact);
  const places = judged ? placesShown(data.total) : Infinity;
  const viewer = useSession().actor.id;
  const digits = Math.max(...rows.map((r) => String(r.rank).length));
  const widest = Math.max(...rows.map((r) => formatValue(board, r.value).length));
  return (
    <ol
      className="board-rows"
      data-judged={judged || undefined}
      data-plain={!places || undefined}
      aria-label={board.title}
      style={{ '--rank': `${digits}ch`, '--value': `${widest}ch` } as CSSProperties}
    >
      {rows.map((r, i) => {
        const mine = r.player === (data.me?.player ?? (judged ? viewer : undefined));
        const ranked = r.rank > 0 && r.rank <= places;
        const face = !r.example && <Avatar name={r.name} player={r.player} />;
        return (
          <Fragment key={r.player}>
            {i === gap && (
              <li className="board-gap" aria-hidden="true">
                <Icon name="more" />
              </li>
            )}
            <li
              className="board-row"
              aria-current={mine || undefined}
              data-lead={(ranked && r.rank === 1) || undefined}
              data-honored={r.player === honored || undefined}
            >
              <div className="board-line">
                {places > 0 && <span className="board-rank">{ranked ? r.rank : ''}</span>}
                {mine ? (
                  <span className="board-who">
                    {face}
                    <span className="board-name">You</span>
                  </span>
                ) : r.example ? (
                  <span className="board-who">
                    <span className="tag">{r.name}</span>
                  </span>
                ) : (
                  <Link className="board-who" to={profilePath(r.player)}>
                    {face}
                    <span className="board-name">{r.name}</span>
                  </Link>
                )}
                {judged ? (
                  (ranked || mine) &&
                  !!r.votes &&
                  !(board.kind === 'votes' && board.votes.style === 'split') && (
                    <b>{resultOf(board, r)}</b>
                  )
                ) : (
                  <>
                    {board.kind === 'votes' &&
                      (board.votes.tally === 'average' || r.votes !== r.value) && (
                        <span className="board-count">{plural(r.votes ?? 0, 'vote')}</span>
                      )}
                    {r.time !== undefined && (
                      <span className="board-count" title="Time taken">
                        {duration(r.time)}
                      </span>
                    )}
                    <b>{formatValue(board, r.value)}</b>
                  </>
                )}
                {(!mine || judged) && extra(r, i)}
              </div>
              {r.entry !== undefined && (
                <Entry
                  entry={r.entry}
                  format={board.kind === 'votes' ? board.format : undefined}
                  compact={compact}
                  veiled={judged && !mine}
                  split={
                    board.kind === 'votes' && board.votes.style === 'split' && r.votes
                      ? splitOf(r.sum ?? 0, r.votes)
                      : undefined
                  }
                />
              )}
            </li>
          </Fragment>
        );
      })}
    </ol>
  );
}

function One({
  game,
  board,
  compact,
  version,
  vote,
  ranksOnly,
  past,
  titled,
  shared,
  note,
  more,
}: {
  game: GameDetail;
  past?: string;
  shared?: string;
  /** Whether the heading names the board. */
  titled: boolean;
  board: ManifestBoard;
  compact: boolean;
  version: number;
  vote: boolean;
  ranksOnly: boolean;
  note?: BoardNote;
  more?: string;
}) {
  const { actor, day: today } = useSession();
  const judged = isJudged(board) ? (board as VoteManifest) : null;
  const limit = compact ? (board.kind === 'votes' ? 4 : 6) : judged ? 30 : 50;
  const periodic = ['day', 'week', 'month'].includes(board.period as string);
  // Judged boards open on their latest results.
  const latest = (judged && lastRound(judged, Date.now())?.day) || today;
  const earlier = (d: string) =>
    d < latest && periodKey(board.period, d) !== periodKey(board.period, latest);
  const [day, setDay] = useState(
    past && periodic && earlier(past) ? past : judged ? undefined : shownDay(board.period, today),
  );
  const [tab, setTab] = useState<'vote' | 'ranks'>(vote ? 'vote' : 'ranks');
  const [voted, setVoted] = useState(0);
  const [self] = useState(() => ({}));
  const [hidden, setHidden] = useState<Standing>();
  const { error, run } = useAction();
  const path = `${boardsPath(game.slug)}/${board.id}`;
  const url = `${path}?limit=${limit}${day ? `&day=${day}` : ''}`;
  const loaded = useLoad(`${url}@${version}.${voted}.${actor.id}`, () => api<Leaderboard>(url), {
    keep: true,
  });
  useChanges(path, self, () => setVoted((n) => n + 1));
  const data = loaded.status === 'ready' ? loaded.data : undefined;
  const votes = board.kind === 'votes';
  const tabs = votes && !day && !ranksOnly;
  const voting = tabs && tab === 'vote';
  const paged = !compact && periodic && !(judged && voting);
  const roundDay = data?.round?.day ?? day;

  const hide = (r: Standing, on: boolean) =>
    run(async () => {
      await api(`${path}/hide`, { player: r.player, hidden: on, day: roundDay });
      setHidden(on ? r : undefined);
      loaded.retry();
      announce(path, self);
    });
  const go = (by: 1 | -1) => {
    const next = shift(board.period, day ?? latest, by);
    const back = by === 1 && shift(board.period, next, 1) > latest;
    setHidden(undefined);
    setDay(back || next >= latest ? undefined : next);
  };

  const coming = judged && roundNow(judged, Date.now());
  const when = judged
    ? voting
      ? undefined
      : day || (data && (data.rows.length || data.round?.rest))
        ? compact || !periodic
          ? roundLabel(judged, roundDay ?? latest, today)
          : undefined
        : coming && coming.closes > Date.now()
          ? `Results ${until(coming.closes)}`
          : undefined
    : compact && day && periodic
      ? periodLabel(board.period, day, false)
      : data && closes(data.endsAt);
  const how = describe(board);
  const shown = voting ? undefined : data;
  const offer = tabs && data?.period !== null;
  // An empty board says the note itself, unless it has an action of its own.
  const folded = !!note && !!shown && !listed(shown).length && !offer;
  const open = isPublic(game);
  const period = (d?: string) => periodKey(board.period, d ?? latest);
  const honored = (r: Standing | null | undefined) =>
    isTopPlace(r) && (!judged || r!.rank <= placesShown(shown?.total ?? 0));
  const visitor =
    open && shared && shared !== actor.id && period(past) === period(day)
      ? shown?.rows.find((r) => r.player === shared && honored(r))
      : undefined;
  const mine = open && !visitor && honored(shown?.me) ? shown!.me! : undefined;
  const over = !!day || !!judged;
  const ownOptions = (d: Leaderboard, entry: Standing, link: string) => (
    <Slot
      name="board.entry"
      props={{
        game,
        board,
        day: roundDay,
        entry,
        own: d.ownLink ?? link,
        label: 'your entry',
        changed: () => {
          loaded.retry();
          announce(path, self);
        },
      }}
    />
  );
  const shareOwn = () => {
    const me = shown?.me;
    if (!judged || !shown || !me?.id) return null;
    const share = (
      <Slot
        name="board.share"
        props={{ game, board: judged, link: shown.ownLink ?? me.id, own: true, over: true }}
      />
    );
    // An entry listed below has its options there.
    if (shown.rows.some((r) => r.player === me.player)) return share;
    return (
      <span className="judge-tools">
        {share}
        {ownOptions(shown, me, me.id)}
      </span>
    );
  };
  const total = judged
    ? shown?.total && placesShown(shown.total)
      ? plural(shown.total, 'entry', 'entries')
      : null
    : shown?.rows.length
      ? votes
        ? plural(shown.total, 'entry', 'entries')
        : plural(shown.total, 'player')
      : null;

  return (
    <section className="board">
      {(titled || how || when) && (
        <div className="board-head">
          <div>
            {titled && <h2>{board.title}</h2>}
            {how && <p className="hint">{how}</p>}
          </div>
          {when && (
            <span className="board-when">
              <Icon name="clock" size={13} />
              {when}
            </span>
          )}
        </div>
      )}
      {paged && (
        <div className="board-pager">
          <Button kind="quiet" aria-label="Earlier" onClick={() => go(-1)}>
            <Icon name="prev" />
          </Button>
          <span>
            {judged
              ? roundLabel(judged, day ?? latest, today)
              : periodLabel(board.period, day ?? today, !day)}
          </span>
          <Button kind="quiet" aria-label="Later" disabled={!day} onClick={() => go(1)}>
            <Icon name="next" />
          </Button>
        </div>
      )}
      {tabs && (
        <Tabs
          label="Voting"
          tabs={
            judged
              ? [
                  { id: 'ranks', label: 'Results' },
                  { id: 'vote', label: JUDGING[judged.votes.style!].tab },
                ]
              : [
                  { id: 'ranks', label: 'Standings' },
                  { id: 'vote', label: 'Vote' },
                ]
          }
          value={tab}
          onChange={setTab}
        />
      )}
      <Problem>{error}</Problem>
      {hidden && (
        <p className="muted board-aside" role="status">
          Hid {hidden.name}. <TextButton onClick={() => hide(hidden, false)}>Undo</TextButton>
        </p>
      )}
      {voting ? (
        <Voting
          path={path}
          game={game}
          version={version}
          done={
            <Button onClick={() => setTab('ranks')}>
              {judged ? 'See results' : 'See standings'}
            </Button>
          }
        />
      ) : (
        <Load of={loaded}>
          {(d) => {
            const rows = listed(d);
            if (rows.length)
              return (
                <>
                  {judged && <Prompt prompt={d.round?.prompt} compact={compact} />}
                  {visitor && (
                    <TopLine
                      action={
                        <ButtonLink small to={playPath(game.slug)}>
                          Play
                        </ButtonLink>
                      }
                    >
                      <b>{visitor.name}</b> {over ? 'finished' : 'is'} in {ordinal(visitor.rank)}{' '}
                      place
                    </TopLine>
                  )}
                  {mine && (
                    <TopLine
                      action={
                        shareOwn() || (
                          <SharePlace game={game} of={d} day={roundDay ?? today} small>
                            Share<span className="sr-only"> your place</span>
                          </SharePlace>
                        )
                      }
                    >
                      <b>{cheer(mine.rank, d.total, over)}</b>
                    </TopLine>
                  )}
                  {judged && d.me && !mine && (
                    <div className="judge-note">
                      <span>{kindNote(judged, d.me, d.total)}</span>
                      {shareOwn()}
                    </div>
                  )}
                  <Rows
                    data={
                      judged
                        ? {
                            ...d,
                            rows: compact
                              ? [
                                  ...rows.slice(0, limit),
                                  ...rows.slice(limit).filter((r) => r.player === actor.id),
                                ]
                              : rows,
                          }
                        : d
                    }
                    limit={limit}
                    compact={compact}
                    honored={(visitor ?? mine)?.player}
                    extra={(r, i) =>
                      judged && r.player === (d.me?.player ?? actor.id) ? (
                        r.id && (
                          <>
                            {!d.me && (
                              <Slot
                                name="board.share"
                                props={{
                                  game,
                                  board: judged,
                                  link: d.ownLink ?? r.id,
                                  own: true,
                                  over: true,
                                  compact: true,
                                }}
                              />
                            )}
                            {ownOptions(d, r, r.id)}
                          </>
                        )
                      ) : (
                        <>
                          {judged && r.id && !r.example && (
                            <Slot
                              name="board.share"
                              props={{
                                game,
                                board: judged,
                                link: r.id,
                                over: true,
                                label: `${r.name}'s entry`,
                                compact: true,
                              }}
                            />
                          )}
                          <Slot
                            name="board.entry"
                            props={{
                              game,
                              board,
                              day: roundDay,
                              entry: r,
                              label: r.example ? `example ${i + 1}` : `${r.name}'s result`,
                              changed: () => {
                                loaded.retry();
                                announce(path, self);
                              },
                              hide: () => void hide(r, true),
                            }}
                          />
                        </>
                      )
                    }
                  />
                </>
              );
            const said =
              judged && d.period !== null
                ? day
                  ? { title: 'No one entered then' }
                  : {
                      title: 'No results yet',
                      text: 'Entries and names stay hidden until judging ends.',
                    }
                : emptiness(board, {
                    period: d.period,
                    past: !!day,
                    member: hasAccount(actor),
                  });
            const way = folded ? note?.action : undefined;
            return (
              <Notice
                art={<Podium />}
                title={said.title}
                action={
                  offer ? (
                    <Button onClick={() => setTab('vote')}>
                      {judged ? 'See this round' : 'See entries'}
                    </Button>
                  ) : (
                    way && <Button onClick={way.run}>{way.label}</Button>
                  )
                }
              >
                {folded
                  ? votes && said.text
                    ? `${said.text} ${note?.text}`
                    : note?.text
                  : said.text}
              </Notice>
            );
          }}
        </Load>
      )}
      {note && !folded && loaded.status !== 'loading' && (
        <p className="board-aside">
          {note.text}
          {note.action && (
            <>
              {' '}
              <TextButton onClick={note.action.run}>{note.action.label}</TextButton>
            </>
          )}
        </p>
      )}
      {(total || more) && (
        <div className="board-foot">
          {total && <span>{total}</span>}
          {more && (
            <Link to={more}>
              {judged ? 'All results' : 'Full leaderboard'}
              <Icon name="next" size={14} />
            </Link>
          )}
        </div>
      )}
    </section>
  );
}

type Picked = { slug: string; from?: string | null; id?: string | null };
/** The board last picked on a game page, kept while its dialog is closed. */
let kept: Picked | null = null;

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
  votedElsewhere,
  day,
  shared,
  note,
  more,
}: {
  game: GameDetail;
  /** A past day whose standings show first. */
  day?: string;
  /** A player who shared their place on the `first` board. */
  shared?: string;
  compact?: boolean;
  version?: number;
  first?: string | null;
  vote?: boolean;
  /** Id of a board whose voting is already on the page. */
  votedElsewhere?: string;
  /** Why the match on screen doesn't count here. */
  note?: BoardNote;
  /** Where the full leaderboard of a board is. */
  more?: (board: ManifestBoard) => string;
}) {
  const { boards } = game.manifest;
  const [picked, setPicked] = useState<Picked>(() =>
    compact && kept?.slug === game.slug ? kept : { slug: game.slug, from: first, id: first },
  );
  const pick = (id: string) => {
    const next = { slug: game.slug, from: first, id };
    if (compact) kept = next;
    setPicked(next);
  };
  const id = picked.from === first ? picked.id : first;
  const board = boards.find((b) => b.id === id) ?? boards[0];
  if (!board) return null;
  return (
    <div className="section boards">
      {boards.length > 1 ? (
        <Tabs
          fit
          label="Leaderboards"
          tabs={boards.map((b) => ({ id: b.id, label: b.title }))}
          value={board.id}
          onChange={pick}
        />
      ) : null}
      <One
        key={`${board.id}@${day ?? ''}`}
        past={day}
        shared={board.id === first ? shared : undefined}
        titled={boards.length === 1}
        game={game}
        board={board}
        compact={compact}
        version={version}
        vote={vote && board.id === first}
        ranksOnly={board.id === votedElsewhere}
        note={note}
        more={more?.(board)}
      />
    </div>
  );
}
