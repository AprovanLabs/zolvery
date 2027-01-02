// What matches and leaderboards add to the home and game pages.
import { useEffect, useRef, useState } from 'react';
import {
  type BoardOverview,
  CHALLENGES,
  can,
  hasAccount,
  isJudged,
  isPublic,
  lastRound,
  type Progress,
  placesShown,
  type Today,
} from 'zolvery/platform';
import {
  type Cadence,
  cadenceOf,
  counts,
  dealOf,
  type ManifestBoard,
  type MatchHost,
  type MatchKind,
  ranks,
} from 'zolvery/runtime';
import { api, shared, useLoad, useSession } from '../app/api';
import type { GameSlot, Slots } from '../app/features';
import { CADENCE, plural } from '../app/format';
import { useObservation } from '../app/GameFrame';
import { Slot } from '../app/registry';
import { Link } from '../app/router';
import { BarButton, Button, ButtonLink, ShareButton, Strip } from '../app/ui';
import { DayLeft } from '../play/layout';
import { boardsPage, contentPage, playPath, SETUP } from '../play/model';
import { Boards, boardsPath, SignIn } from './Board';
import { addsPastDays, suppliesContent } from './Content';
import {
  boardsFor,
  earned,
  kindNote,
  PAUSED,
  placeLine,
  roundLabel,
  sharedResult,
  standingLine,
} from './format';
import { DAILY, type LiveHost, liveModes, liveOf, RANKED } from './live';
import { useChanges } from './shared';
import { SharePlace, TopPlace } from './TopPlace';
import { Voting } from './Voting';

/** Counts up whenever a match opens or ends. */
function useTurns(host: MatchHost | null) {
  const [turns, setTurns] = useState(0);
  const last = useRef(host);
  useEffect(() => {
    if (!host) return;
    if (last.current !== host) {
      last.current = host;
      setTurns((v) => v + 1);
    }
    let over = !!host.get().result;
    return host.subscribe(() => {
      if (!over && host.get().result) setTurns((v) => v + 1);
      over = !!host.get().result;
    });
  }, [host]);
  return turns;
}

const ballotFor = (order: ManifestBoard[], kind: MatchKind) =>
  order.find((b) => b.kind === 'votes' && counts(b, kind));

export function PanelBoards({ game, host, mode, modes, setMode }: GameSlot) {
  const turns = useTurns(host);
  const live = liveModes(game);
  const practicing = mode === 'local' && modes.length > 0;
  const back = modes.find((m) => m.ranks && (m.ranks === 'daily' || ranks(game.manifest, m.ranks)));
  const match = liveOf(host);
  const past = match?.archived ? match.observation.day : undefined;
  const kind: MatchKind =
    (past ? 'daily' : undefined) ??
    modes.find((m) => m.id === mode)?.ranks ??
    (live[0] === DAILY && mode === SETUP ? 'daily' : undefined) ??
    back?.ranks ??
    (live[0] === DAILY ? 'daily' : 'solo');
  const order = boardsFor(game.manifest, kind);
  const settled = match?.ranked && match.status === 'finished';
  // A day added after it passed was never live, so it has no results.
  if (past && match?.info?.backfill) return null;
  return (
    <Boards
      game={game}
      compact
      version={turns}
      first={order[0]?.id}
      day={past}
      votedElsewhere={settled ? ballotFor(order, kind)?.id : undefined}
      note={
        past
          ? {
              text:
                mode === CHALLENGES
                  ? "Playing a shared entry doesn't change these results."
                  : "Replays don't change these results.",
            }
          : match?.guest && match.status !== 'open'
            ? { text: "Games started without an account don't count here." }
            : practicing && (back || !live.length)
              ? {
                  text: "This game isn't ranked.",
                  action: back && {
                    label:
                      back.id === DAILY
                        ? `Play ${CADENCE[cadenceOf(game.manifest)].own} game`
                        : back.ranks === 'online'
                          ? 'Play with friends'
                          : 'Play ranked',
                    run: () => setMode(back.id),
                  },
                }
              : undefined
      }
      more={(board) => boardsPage(game.slug, board.id, false, past)}
    />
  );
}

function attempts(t: Today, open: boolean, c: Cadence, round?: string) {
  const left = Math.max(0, t.attempts - t.used);
  if (open && round) return `One entry a ${round}`;
  if (open) return t.attempts === 1 ? `One attempt a ${c}` : `Attempt ${t.used} of ${t.attempts}`;
  return left ? `${plural(left, 'attempt')} left` : `Done for ${CADENCE[c].now}`;
}

function DailyStrip({
  host,
  cadence,
  round,
  paused,
}: {
  host: MatchHost;
  cadence: Cadence;
  /** The boards of a game whose entries may be paused. */
  paused?: string;
  /** The longer round that daily matches of this game enter. */
  round?: string;
}) {
  useObservation(host);
  const live = liveOf(host);
  const seen = useLoad(`${paused}@${live?.id}`, async () =>
    paused ? (await api<BoardOverview[]>(paused)).some((b) => b.paused) : false,
  );
  if (!live?.daily || !live.today || live.archived) return null;
  const open = live.status === 'open';
  // Once the match ends, the ballot under it says so.
  if (open && seen.status === 'ready' && seen.data) return <Strip end="Paused">{PAUSED}</Strip>;
  const end = attempts(live.today, open, cadence, round);
  const w = CADENCE[cadence];
  if (live.today.match?.id !== live.id) return <Strip end={end}>{w.last} game</Strip>;
  return (
    <Strip end={end}>
      {!open && live.today.used >= live.today.attempts ? (
        <>
          Next game in <DayLeft cadence={cadence} />
        </>
      ) : (
        `${w.Own} game`
      )}
    </Strip>
  );
}

export function Banner({ game, host, mode, modes }: GameSlot) {
  const { actor } = useSession();
  const live = liveModes(game);
  useEffect(() => forget, []);
  const cadence = cadenceOf(game.manifest);
  const round = dealOf(game.manifest)?.period;
  if (mode === DAILY)
    return host ? (
      <DailyStrip
        host={host}
        cadence={cadence}
        round={round === 'week' || round === 'month' ? round : undefined}
        paused={
          hasAccount(actor) && game.manifest.boards.some(isJudged)
            ? boardsPath(game.slug)
            : undefined
        }
      />
    ) : null;
  // With no mode at all, the game page itself asks the guest to sign in.
  if (hasAccount(actor) || mode !== 'local' || !modes.length || !live.length) return null;
  // Today's game is open to them, and asks for an account once it ends.
  if (!can(actor, 'game.play', game) || modes.some((m) => m.id === DAILY)) return null;
  const next = playPath(game.slug, live[0]);
  return game.manifest.boards.length ? (
    <SignIn next={next}>This game isn't ranked</SignIn>
  ) : (
    <SignIn next={next} label="Sign in to play">
      {CADENCE[cadence].Own} game is online
    </SignIn>
  );
}

function Placing({ game, host, mode, modes, setMode }: Slots['game.result']) {
  const live = liveOf(host)!;
  const { day: today } = useSession();
  const { boards } = game.manifest;
  const path = boardsPath(game.slug);
  const loaded = useLoad(
    `${path}@${live.id}`,
    () => (boards.length ? api<BoardOverview[]>(path) : Promise.resolve([])),
    { keep: true },
  );
  const kind: MatchKind =
    modes.find((m) => m.id === mode)?.ranks ?? (live.daily ? 'daily' : 'solo');
  const order = boardsFor(game.manifest, kind);
  // An entry made without an account stays private.
  const entered = ballotFor(order, kind);
  const ballot = live.guest ? undefined : entered;
  const ballotPath = ballot ? `${path}/${ballot.id}` : '';
  const [self] = useState(() => ({}));
  useChanges(ballotPath, self, loaded.retry);
  if (loaded.status === 'loading') return null;
  const seen = loaded.status === 'ready' ? loaded.data : [];
  const placed = order.map((b) => seen.find((o) => o.board.id === b.id)).find((o) => o?.me);
  const top =
    placed &&
    live.status === 'finished' &&
    live.ranked &&
    isPublic(game) &&
    earned(placed, kind, live.observation, today)
      ? placed
      : undefined;
  const done =
    live.daily && live.today?.match?.id === live.id && live.today.used >= live.today.attempts;
  const other = done
    ? (modes.find((m) => m.id === RANKED) ?? modes.find((m) => m.id === 'local'))
    : undefined;

  const { day, result } = live.observation;
  const shareable =
    live.daily &&
    live.status === 'finished' &&
    live.today?.match?.id === live.id &&
    result &&
    result.forfeit === undefined &&
    !game.private &&
    !game.hidden;
  const shareKind = ballot || !done ? 'secondary' : 'primary';
  const share = top ? (
    <SharePlace game={game} of={top} day={day} kind={shareKind}>
      {shareable ? 'Share result' : 'Share your place'}
    </SharePlace>
  ) : (
    shareable &&
    // Results of judged rounds are still sealed.
    !order.some(isJudged) && (
      <ShareButton
        kind={shareKind}
        of={{
          url: location.origin + playPath(game.slug, DAILY),
          title: game.manifest.name,
          text: sharedResult(game.manifest, { day, result }, placed, live.today?.attempts === 1),
        }}
      >
        Share result
      </ShareButton>
    )
  );

  const showcase =
    !ballot && entered && isJudged(entered) && entered.votes.showcase ? entered : undefined;

  if (!placed && !ballot && !showcase && !other && !share) return null;
  return (
    <div className="board-outcome">
      {top ? (
        <TopPlace
          of={top}
          to={boardsPage(game.slug, top.board.id)}
          fresh={!!(host as LiveHost).watched}
        />
      ) : placed?.me && isJudged(placed.board) ? (
        <Link className="board-place" to={boardsPage(game.slug, placed.board.id)}>
          <b>
            {placed.me.rank <= placesShown(placed.total)
              ? placeLine(placed.me.rank, placed.total)
              : kindNote(placed.board, placed.me, placed.total)}
          </b>
          <span>
            {roundLabel(placed.board, lastRound(placed.board, Date.now())?.day ?? day, today)}
          </span>
        </Link>
      ) : (
        placed?.me && (
          <Link className="board-place" to={boardsPage(game.slug, placed.board.id)}>
            <b>{placeLine(placed.me.rank, placed.total)}</b>
            <span>{standingLine(placed.board, placed.me)}</span>
          </Link>
        )
      )}
      {ballot && share}
      {ballot && (
        <Voting
          path={ballotPath}
          game={game}
          inline
          done={
            <ButtonLink kind="secondary" to={boardsPage(game.slug, ballot.id)}>
              {isJudged(ballot) ? 'See results' : 'See standings'}
            </ButtonLink>
          }
        />
      )}
      {showcase && <Slot name="board.showcase" props={{ game, board: showcase, inline: true }} />}
      {(other || (share && !ballot)) && (
        <div className="actions-even">
          {!ballot && share}
          {other && (
            <Button
              kind={ballot ? 'quiet' : share ? 'secondary' : 'primary'}
              onClick={() => setMode(other.id)}
            >
              {other.id === RANKED ? 'Play another ranked game' : 'Keep practicing'}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

export function Outcome(props: Slots['game.result']) {
  const live = liveOf(props.host);
  // A run left early on the last attempt still offers another way to play.
  const over =
    ((live?.ranked || (live?.guest && !live.archived)) && live.status === 'finished') ||
    (live?.daily && !live.archived && live.status === 'closed');
  return live && over ? <Placing key={live.id} {...props} /> : null;
}

export function ContentAction({ game }: GameSlot) {
  const { actor } = useSession();
  if (suppliesContent(actor, game))
    return (
      <BarButton
        icon="edit"
        label={`${CADENCE[cadenceOf(game.manifest)].label} content`}
        to={contentPage(game.slug)}
      />
    );
  if (addsPastDays(actor, game))
    return <BarButton icon="clock" label="Add past days" to={contentPage(game.slug)} />;
  return null;
}

// Every row on the home page shares one request.
const { get: progress, forget } = shared<Progress>(() => api<Progress>('/today').catch(() => ({})));

function Status({ slug, who, now }: { slug: string; who: string; now: string }) {
  const loaded = useLoad(who, () => progress(who), { renew: 0 });
  const p = loaded.status === 'ready' ? loaded.data[slug] : undefined;
  if (!p) return null;
  if (p.rank !== null) return `#${p.rank} today`;
  return p.status === 'open' ? 'In progress' : `Played ${now}`;
}

export function HomeStatus({ game }: Slots['home.game']) {
  const { actor, day } = useSession();
  const { daily, boards } = game.manifest;
  const ranks = hasAccount(actor) && boards.some((b) => b.period === 'day');
  if (!daily && !ranks) return null;
  return (
    <Status
      slug={game.slug}
      who={`${actor.id}@${day}`}
      now={CADENCE[cadenceOf(game.manifest)].now}
    />
  );
}
