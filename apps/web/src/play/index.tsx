import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { can, type GameDetail, GUEST, type Session, signInPath } from 'zolvery/platform';
import { createLocalHost, type MatchHost, newSeed, type Rules } from 'zolvery/runtime';
import { keepRecent, recheck, storedGame } from '../../pwa/client';
import { ONLINE_ONLY } from '../../pwa/shared';
import { ApiFailure, apiOrStored, unreachable, useLoad, useSession } from '../app/api';
import { defineFeature, type GameSlot, type Mode } from '../app/features';
import { FRAME_LOST } from '../app/frames';
import { fetchRules } from '../app/local';
import { filled, Slot, sources, watchers } from '../app/registry';
import type { Params } from '../app/router';
import { type HostSource, type LobbySource, type Opened, Unavailable } from '../app/sources';
import {
  BarButton,
  Button,
  ButtonLink,
  Load,
  Notice,
  Page,
  Section,
  Strip,
  Tabs,
  TextButton,
} from '../app/ui';
import { About, BACK, GameLayout } from './layout';
import { played, recall, remember } from './memory';
import { type Choices, choicesFor, localBlock, playPath, setupFor } from './model';
import { hasChoices, SetupForm } from './setup';
import { Stage } from './stage';

const BROKEN = 'Something went wrong in this game. Starting over usually helps.';
const LOCAL = 'local';

/** Plain words for a failure. Only messages written for players pass through. */
const explain = (e: unknown) => (e instanceof ApiFailure ? e.message : BROKEN);

function localSource(day: () => string): HostSource {
  let rules: Promise<Rules> | undefined;
  return {
    id: LOCAL,
    label: 'Practice',
    offers: (game) => !localBlock(game),
    async open(game, { seats, settings, onError }) {
      rules ??= fetchRules(game.rules).catch(() => {
        rules = undefined;
        throw new ApiFailure(0, "This game couldn't be downloaded. Check your connection.");
      });
      // Practice gets a new puzzle every time.
      const config = { seed: newSeed(), day: day(), settings, seats, daily: false };
      return { host: await createLocalHost(await rules, game.manifest, config, { onError }) };
    },
  };
}

type Source = HostSource | LobbySource;
const isLobby = (s: Source): s is LobbySource => 'lobby' in s;

/**
 * `offline` keeps the table to local practice. `onLost` may take over when an
 * online match can't open for lack of a connection.
 */
function useTable(
  game: GameDetail,
  offered: Source[],
  offline = false,
  onLost?: () => Promise<boolean>,
) {
  const session = useSession();
  const { day } = session;
  // Signing back in after reconnecting mustn't restart an offline match.
  const actor = offline ? GUEST : session.actor;
  const lost = useRef(onLost);
  lost.current = onLost;
  const { manifest } = game;
  const key = `setup.${game.slug}`;
  const today = useRef(day);
  today.current = day;
  const [local] = useState(() => localSource(() => today.current));
  const usable = can(actor, 'game.play', game)
    ? [...offered.filter((s) => !isLobby(s)), local, ...offered.filter(isLobby)].filter((s) =>
        s.offers(game, actor),
      )
    : [];
  const [wanted, setWanted] = useState(() => new URLSearchParams(location.search).get('mode'));
  const source = usable.find((s) => s.id === wanted) ?? usable[0];
  const online = !!source && source !== local;
  const Lobby = source && isLobby(source) ? source.lobby : null;

  const [saved, setSaved] = useState(() => recall<Choices>(key));
  const choices = useMemo(() => choicesFor(manifest, saved, online), [manifest, saved, online]);
  const setup = useMemo(() => setupFor(choices), [choices]);
  const [turn, setTurn] = useState({ n: 0, fresh: false });
  const [opened, setOpened] = useState<Opened | null>(null);
  const [closed, setClosed] = useState<Unavailable | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const watching = useRef<(from: 'rules' | 'view', error: Error) => void>(() => {});
  // Kept while the next match loads, so controls don't flicker.
  const [fixed, setFixed] = useState<{ id: string; daily: boolean } | null>(null);

  useEffect(() => {
    let made: MatchHost | undefined;
    let live = true;
    const seen = source && !offline ? watchers.flatMap((w) => w(game, source.id) ?? []) : [];
    const offs: (() => void)[] = [];
    const report = (from: 'rules' | 'view', error: Error) => {
      for (const w of seen) w.fail?.(from, error, made ?? null);
    };
    watching.current = report;
    const fail = (e: Error) => {
      if (!live) return;
      if (!(e instanceof ApiFailure)) report('rules', e);
      setFailed(explain(e));
    };
    setFailed(null);
    setClosed(null);
    setOpened(null);
    if (source && isLobby(source)) return;
    source?.open(game, { ...setup, fresh: turn.fresh, onError: fail }).then(
      (o) => {
        if (!live) return o.host.close();
        made = o.host;
        for (const w of seen) {
          const off = w.open?.(o.host);
          if (off) offs.push(off);
        }
        setOpened(o);
        setFixed({ id: source.id, daily: o.host.get().daily === true });
      },
      async (e) => {
        if (!live) return;
        if (e instanceof Unavailable) return setClosed(e);
        if (source !== local && lost.current && unreachable(e) && (await lost.current())) return;
        fail(e);
      },
    );
    return () => {
      live = false;
      for (const off of offs) off();
      made?.close();
    };
  }, [game, source, setup, turn, actor.id]);

  const modes: Mode[] = usable.map(({ id, label, ranks }) => ({ id, label, ranks }));
  const restart = () => setTurn((t) => ({ n: t.n + 1, fresh: true }));
  const slot: GameSlot = {
    game,
    host: opened?.host ?? null,
    mode: source?.id ?? LOCAL,
    modes,
    setMode(id) {
      if (id === source?.id) return;
      setWanted(id);
      setTurn((t) => ({ n: t.n + 1, fresh: false }));
      history.replaceState(history.state, '', playPath(game.slug, id));
    },
  };
  // A daily match from the server has fixed seats and settings.
  const daily = online && fixed?.id === source.id && fixed.daily;
  return {
    slot,
    choices,
    setup,
    online,
    frame: opened?.frame ?? game.frame,
    failed,
    closed,
    none: !source,
    Lobby,
    editable: !!source && !Lobby && !closed && !daily && hasChoices(manifest, online),
    again: opened && opened.again !== false ? restart : undefined,
    retry: () => setTurn((t) => ({ n: t.n + 1, fresh: false })),
    choose(next: Choices) {
      remember(key, next);
      setSaved(next);
      setTurn((t) => ({ n: t.n + 1, fresh: true }));
    },
    fail: (reason: string) => {
      if (reason === FRAME_LOST) return setFailed(reason);
      watching.current('view', new Error(reason));
      setFailed(BROKEN);
    },
  };
}

const blockedBy = (game: GameDetail): { title: string; body: string; signIn?: boolean } =>
  game.hidden
    ? { title: 'This game is hidden', body: "Players can't see or play it right now." }
    : (localBlock(game) ?? { title: "This game isn't open yet", body: 'Check back soon.' });

const NeedsConnection = ({ action }: { action?: ReactNode }) => (
  <Notice title="This game needs a connection" action={action}>
    It's played online only. It will open when you're back online.
  </Notice>
);

function Blocked({ game, offline }: { game: GameDetail; offline?: boolean }) {
  const { actor, signIn } = useSession();
  const why = blockedBy(game);
  if (offline && why.signIn) return <NeedsConnection />;
  if (!why.signIn) return <Notice title={why.title}>{why.body}</Notice>;
  if (actor.id || !signIn)
    return <Notice title="This game isn't open yet">Check back soon.</Notice>;
  return (
    <Notice
      title={why.title}
      action={<ButtonLink to={signInPath(location.pathname + location.search)}>Sign in</ButtonLink>}
    >
      {why.body}
    </Notice>
  );
}

function Table({
  game: loaded,
  offline: started,
  rejoin,
}: {
  game: GameDetail;
  offline: boolean;
  rejoin: () => void;
}) {
  const { offline: away, refresh } = useSession();
  // The copy practiced on after the connection was lost on this page.
  const [copy, setCopy] = useState<GameDetail | null>(null);
  const offline = started || !!copy;
  const game = copy ?? loaded;
  const seen = useRef(false);
  if (away) seen.current = true;
  const back = offline && seen.current && !away;

  // What the server said last outranks an older stored copy.
  const practice = async () => {
    if (loaded.hidden || localBlock(loaded)) return null;
    const found = await storedGame(loaded.slug);
    return found?.version === loaded.version ? loaded : found;
  };
  const fallBack = async () => {
    const found = await practice();
    if (!found) return false;
    const now = await apiOrStored<Session>('/session').catch(() => null);
    if (!now?.offline) return false;
    setCopy(found);
    void refresh();
    return true;
  };

  const t = useTable(game, offline ? NONE : sources, offline, fallBack);
  const { manifest } = game;
  const { slot } = t;
  const { host, mode, modes, setMode } = slot;
  const boards = manifest.boards.length > 0;
  const other = modes.find((m) => m.id !== mode);
  const spareMode = modes.find((m) => m.id === LOCAL);
  useEffect(() => {
    if (!host) return;
    played(game.slug);
    if (!offline) keepRecent(game.slug);
  }, [host]);

  useEffect(() => {
    if (!started && localBlock(loaded)) void recheck(loaded.slug);
  }, [loaded]);

  const cutOff = !offline && !!away;
  const [spare, setSpare] = useState<GameDetail | null>(null);
  useEffect(() => {
    if (!cutOff || t.none) return;
    // Practice already under way carries on.
    if (!t.online) return setCopy(loaded);
    let live = true;
    practice().then((found) => live && setSpare(found));
    return () => {
      live = false;
    };
  }, [cutOff, t.online, t.none]);

  return (
    <GameLayout
      game={game}
      scores={boards && !offline}
      primary={
        t.again && !t.failed && <BarButton icon="restart" label="Restart" onClick={t.again} />
      }
      panel={
        <>
          {boards && <Slot name="game.boards" props={slot} off={offline} />}
          {t.editable && (
            <Section title="This table">
              <SetupForm
                manifest={manifest}
                value={t.choices}
                onChange={t.choose}
                online={t.online}
              />
            </Section>
          )}
          <About game={game} actions={<Slot name="game.actions" props={slot} off={offline} />}>
            <Slot name="game.about" props={slot} off={offline} />
          </About>
        </>
      }
    >
      <div className="play-top" data-modes={modes.length > 1 || undefined}>
        {modes.length > 1 && (
          <Tabs segmented label="Mode" tabs={modes} value={mode} onChange={setMode} />
        )}
        {offline && !t.none && (
          <div className="play-banner" role="status">
            {back ? (
              <Strip end={<TextButton onClick={rejoin}>Go online</TextButton>}>
                You're back online.
              </Strip>
            ) : (
              <Strip end={boards ? 'Not ranked' : 'On this device'}>Offline practice</Strip>
            )}
          </div>
        )}
        {cutOff && t.online && (
          <div className="play-banner" role="status">
            <Strip
              end={
                spare ? (
                  <TextButton onClick={() => setCopy(spare)}>Practice offline</TextButton>
                ) : (
                  'Reconnect to keep playing'
                )
              }
            >
              You're offline
            </Strip>
          </div>
        )}
        {!offline && !cutOff && filled('game.banner') && (
          <div className="play-banner">
            <Slot name="game.banner" props={slot} />
          </div>
        )}
      </div>
      {t.none ? (
        <Blocked game={game} offline={offline} />
      ) : t.Lobby ? (
        <t.Lobby {...slot} setup={t.setup} />
      ) : t.closed ? (
        <Notice
          title={t.closed.title}
          action={
            t.closed.retry ? (
              <div className="actions">
                <Button kind="primary" onClick={t.retry}>
                  {t.closed.retry}
                </Button>
                {spareMode && (
                  <Button onClick={() => setMode(spareMode.id)}>{spareMode.label}</Button>
                )}
              </div>
            ) : (
              other && <Button onClick={() => setMode(other.id)}>{other.label}</Button>
            )
          }
        >
          {t.closed.message}
        </Notice>
      ) : (
        <Stage
          src={t.frame}
          offline={offline && (!!away || !seen.current)}
          title={manifest.name}
          host={host}
          failed={t.failed}
          onFail={t.fail}
          onRestart={t.again}
          onRetry={t.retry}
          extra={
            host && !offline && filled('game.result') ? (
              <Slot name="game.result" props={{ ...slot, host }} />
            ) : undefined
          }
        />
      )}
    </GameLayout>
  );
}

const NONE: HostSource[] = [];

function Embedded({ game }: { game: GameDetail }) {
  const t = useTable(game, NONE);
  const full = playPath(game.slug);
  if (t.none) {
    const why = blockedBy(game);
    return (
      <Notice
        title={why.signIn ? game.manifest.name : why.title}
        action={
          <a className="btn btn-primary" href={full} target="_blank" rel="noopener">
            Open on Zolvery
          </a>
        }
      >
        {why.body}
      </Notice>
    );
  }
  const src = new URL(game.frame, location.href);
  src.searchParams.set('embed', '1');
  return (
    <>
      <main className="play-main">
        <Stage
          src={src.href}
          title={game.manifest.name}
          host={t.slot.host}
          failed={t.failed}
          onFail={t.fail}
          onRestart={t.again}
          onRetry={t.retry}
        />
      </main>
      <footer className="embed-foot">
        <a href={full} target="_blank" rel="noopener">
          <img src="/logo.png" width={18} height={18} alt="" />
          Open on Zolvery
        </a>
      </footer>
    </>
  );
}

function WithGame({
  slug,
  frame,
  away,
  children,
}: {
  slug: string;
  frame: (body: ReactNode) => ReactNode;
  away: ReactNode;
  children: (game: GameDetail, offline: boolean, rejoin: () => void) => ReactNode;
}) {
  const offline = !!useSession().offline;
  // A match started offline stays local until the player chooses otherwise.
  const game = useLoad(slug, () => apiOrStored<GameDetail>(`/games/${encodeURIComponent(slug)}`));
  const missing = game.status === 'error' && game.error instanceof ApiFailure && game.error.offline;
  const { retry } = game;
  useEffect(() => {
    if (missing && !offline) retry();
  }, [missing, offline, retry]);
  if (missing && (game.error as ApiFailure).status === ONLINE_ONLY)
    return frame(<NeedsConnection action={away} />);
  if (missing)
    return frame(
      <Notice title="Not saved for offline" action={away}>
        Connect to the internet to play this game. Games you play are kept here for next time.
      </Notice>,
    );
  if (game.status === 'error') {
    const status = game.error instanceof ApiFailure ? game.error.status : 0;
    if ([401, 403, 404].includes(status))
      return frame(
        <Notice title="Game not found" action={away}>
          It may have been removed, or the link is wrong.
        </Notice>,
      );
  }
  if (game.status !== 'ready') return frame(<Load of={game}>{() => null}</Load>);
  return children(game.data.data, game.data.offline, retry);
}

const Play = ({ params }: { params: Params }) => (
  <WithGame
    slug={params.slug}
    frame={(body) => <Page back={BACK}>{body}</Page>}
    away={<ButtonLink to="/">See all games</ButtonLink>}
  >
    {(game, offline, rejoin) => <Table game={game} offline={offline} rejoin={rejoin} />}
  </WithGame>
);

const bare = (body: ReactNode) => <div className="embed">{body}</div>;

const Embed = ({ params }: { params: Params }) => (
  <WithGame
    slug={params.slug}
    frame={bare}
    away={
      <a className="btn btn-secondary" href="/" target="_blank" rel="noopener">
        See all games
      </a>
    }
  >
    {(game) => bare(<Embedded game={game} />)}
  </WithGame>
);

export default defineFeature({
  routes: [
    { path: '/play/:slug', component: Play },
    { path: '/embed/:slug', component: Embed },
  ],
});
