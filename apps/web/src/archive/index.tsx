import { useState } from 'react';
import {
  type Archive,
  type ArchivedDay,
  type GameDetail,
  hasArchive,
  offered,
  type StartReplay,
  signInPath,
} from 'zolvery/platform';
import { isDay } from 'zolvery/runtime';
import { useAction } from '../app/actions';
import { ApiFailure, api, shared, useApi, useLoad, useSession } from '../app/api';
import { defineFeature, type GameSlot } from '../app/features';
import { plural } from '../app/format';
import { Link, type Params } from '../app/router';
import { type HostSource, Unavailable } from '../app/sources';
import { Button, Icon, Load, Notice, Page, Problem, Row, Rows, Section, Strip } from '../app/ui';
import { SignIn } from '../boards/Board';
import { liveHost, liveOf, needsTerms, start } from '../boards/live';
import { playPath } from '../play/model';
import {
  ARCHIVE,
  archiveApi,
  archivePage,
  byMonth,
  dateOf,
  dayName,
  dayStatus,
  monthShort,
  replayPath,
  shortDay,
  weekday,
} from './model';
import './archive.css';

const FEW = 5;
const PAGE = 28;

const has = (game: GameDetail) => !game.hidden && hasArchive(game.manifest);

const source: HostSource = {
  id: ARCHIVE,
  label: 'Replay',
  exists: has,
  offers: (game, actor) => has(game) && offered(actor, 'game.rank', game),
  linked: (game) => ({ to: archivePage(game.slug), label: 'Past days', more: 'More past days' }),
  async open(game, { fresh, query, onError }) {
    const day = query.get('day');
    const missing = () =>
      new Unavailable('Nothing to play for that day', 'Pick another day from the list.');
    if (!day || !isDay(day)) throw missing();
    try {
      const body: StartReplay = { fresh };
      const m = await start(body, `${archiveApi(game.slug)}/${day}`);
      return { host: liveHost(m, onError, undefined, true), frame: m.frame, version: m.version };
    } catch (e) {
      if (e instanceof ApiFailure && e.code === 'terms')
        throw needsTerms('Accept the terms once to play past days.');
      if (e instanceof ApiFailure && e.status === 404) throw missing();
      if (e instanceof ApiFailure && e.status === 403)
        throw new Unavailable('That day is locked', 'Pick a more recent day.');
      throw e;
    }
  },
};

function DateTile({ day }: { day: string }) {
  return (
    <span className="archive-date" aria-hidden="true">
      <small>{monthShort(day)}</small>
      <b>{dateOf(day)}</b>
    </span>
  );
}

function Days({
  game,
  days,
  grouped,
}: {
  game: GameDetail;
  days: ArchivedDay[];
  grouped?: boolean;
}) {
  const { actor, signIn, day: today } = useSession();
  const can = source.offers(game, actor);
  return (
    <Rows>
      {days.map((d) => {
        const { detail, status, strong } = dayStatus(d, game.manifest);
        const to = replayPath(game.slug, d.day);
        const open = can ? to : !actor.hidden && signIn ? signInPath(to) : undefined;
        return (
          <Row
            key={d.day}
            to={d.locked ? undefined : open}
            icon={<DateTile day={d.day} />}
            title={
              grouped ? (
                <>
                  {weekday(d.day)}
                  <span className="sr-only">, {shortDay(d.day)}</span>
                </>
              ) : (
                dayName(d.day, today)
              )
            }
            detail={detail}
            status={
              d.locked ? (
                <span className="archive-locked">
                  <Icon name="lock" size={13} />
                  {status}
                </span>
              ) : (
                status
              )
            }
            strong={strong}
          />
        );
      })}
    </Rows>
  );
}

const Reach = ({ reach }: { reach: number | null }) =>
  reach === null ? null : (
    <p className="hint archive-note">
      {reach
        ? `The last ${plural(reach, 'day')} ${reach === 1 ? 'is' : 'are'} open to you.`
        : 'Past days are locked for now.'}
    </p>
  );

// Both parts of the setup screen share one request.
const latest = shared<Archive>((key) => api<Archive>(`${key.split(' ')[0]}?limit=${FEW}`), 500);
function useLatest(game: GameDetail) {
  const { actor, day } = useSession();
  const key = `${archiveApi(game.slug)} ${actor.id} ${day}`;
  return useLoad(key, () => latest.get(key));
}

function Recent({ game }: { game: GameDetail }) {
  const loaded = useLatest(game);
  // A server without an archive, or a game without past days, shows nothing here.
  if (loaded.status !== 'ready' || !loaded.data.days.length) return null;
  const { days, before, reach } = loaded.data;
  return (
    <Section
      title="Past days"
      aside={
        before && (
          <Link className="text-link" to={archivePage(game.slug)}>
            See all
          </Link>
        )
      }
    >
      <Days game={game} days={days} />
      <Reach reach={reach} />
    </Section>
  );
}

function Waiting({ game }: { game: GameDetail }) {
  const loaded = useLatest(game);
  const day = loaded.status === 'ready' ? loaded.data.unfinished : undefined;
  if (!day) return null;
  return (
    <Section title="Unfinished replay">
      <Rows>
        <Row
          to={replayPath(game.slug, day)}
          icon={<DateTile day={day} />}
          title={`Game from ${shortDay(day)}`}
          status="Continue"
          strong
        />
      </Rows>
    </Section>
  );
}

const More = ({ game }: GameSlot) => (has(game) ? <Recent game={game} /> : null);

function Resume({ game }: GameSlot) {
  const { actor } = useSession();
  return source.offers(game, actor) ? <Waiting game={game} /> : null;
}

function Banner({ host }: GameSlot) {
  const live = liveOf(host);
  if (!live?.archived) return null;
  return <Strip end="Not ranked">Replay of {shortDay(live.observation.day)}</Strip>;
}

function List({ game, first }: { game: GameDetail; first: Archive }) {
  const [days, setDays] = useState(first.days);
  const [before, setBefore] = useState(first.before);
  const { busy, error, run } = useAction();
  if (!days.length)
    return (
      <Notice title="No past days yet">Each day's game appears here once it has ended.</Notice>
    );
  const more = () =>
    run(async () => {
      const page = await api<Archive>(`${archiveApi(game.slug)}?limit=${PAGE}&before=${before}`);
      setDays([...days, ...page.days]);
      setBefore(page.before);
    });
  return (
    <>
      <h2 className="heading">Past days</h2>
      <p className="muted">
        Play earlier games as often as you like. Replays don't count on leaderboards.
      </p>
      <SignIn label="Sign in">You need an account to play these.</SignIn>
      <Reach reach={first.reach} />
      {byMonth(days).map((g) => (
        <Section key={g.month} title={g.month}>
          <Days game={game} days={g.days} grouped />
        </Section>
      ))}
      <Problem>{error}</Problem>
      {before && (
        <Button className="archive-more" disabled={busy} onClick={more}>
          Show earlier days
        </Button>
      )}
    </>
  );
}

function Loaded({ game }: { game: GameDetail }) {
  const { actor, day } = useSession();
  const path = `${archiveApi(game.slug)}?limit=${PAGE}`;
  const loaded = useLoad(`${path} ${actor.id} ${day}`, () => api<Archive>(path));
  return <Load of={loaded}>{(first) => <List game={game} first={first} />}</Load>;
}

function ArchivePage({ params }: { params: Params }) {
  const game = useApi<GameDetail>(`/games/${encodeURIComponent(params.slug)}`);
  const back = { to: playPath(params.slug), label: 'Back to game' };
  if (game.status !== 'ready')
    return (
      <Page narrow back={back}>
        <Load of={game}>{() => null}</Load>
      </Page>
    );
  const g = game.data;
  return (
    <Page narrow title={g.manifest.name} icon={g.icon} back={back}>
      {has(g) ? (
        <main className="column archive">
          <Loaded game={g} />
        </main>
      ) : (
        <Notice title="No past days">This game doesn't keep earlier days to play.</Notice>
      )}
    </Page>
  );
}

export default defineFeature({
  routes: [{ path: '/archive/:slug', component: ArchivePage }],
  slots: {
    'setup.waiting': [{ component: Resume, order: 10 }],
    'setup.more': [{ component: More }],
    'game.banner': [{ component: Banner }],
  },
  sources: [source],
});
