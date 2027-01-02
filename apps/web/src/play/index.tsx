import { type ReactNode, useEffect, useRef, useState } from 'react';
import { type GameDetail, GUEST, hasAccount, type Session, signInPath } from 'zolvery/platform';
import { cadenceOf, type MatchHost, playsSideways } from 'zolvery/runtime';
import { lockedWords, offlineLock } from '../../pwa/access';
import { keepRecent, recheck, storedGame } from '../../pwa/client';
import { ONLINE_ONLY } from '../../pwa/shared';
import { ApiFailure, apiOrStored, outsideApp, unreachable, useLoad, useSession } from '../app/api';
import { defineFeature, type GameSlot, type MatchSlot, type Mode } from '../app/features';
import { CADENCE } from '../app/format';
import { FRAME_LOST } from '../app/frames';
import { played, recall, remember } from '../app/memory';
import { Sideways, useSideways } from '../app/orientation';
import { admit, filled, Slot, sources, watchers } from '../app/registry';
import { navigate, type Params, useSearch, useStepBack } from '../app/router';
import { SoundButton } from '../app/SoundButton';
import { type HostSource, type Opened, Unavailable } from '../app/sources';
import {
  BarButton,
  Button,
  ButtonLink,
  Icon,
  Load,
  Logo,
  Notice,
  Outside,
  Page,
  Section,
  Strip,
  TextButton,
  WayOut,
} from '../app/ui';
import {
  Entry,
  entered,
  hasEntry,
  isLobby,
  type Source,
  setupKey,
  usable,
  wantsFresh,
} from './entry';
import { hasRules, isNewcomer, needsRules } from './known';
import { About, BACK, backFromHere, GameLayout } from './layout';
import { drop, LOCAL, localSource } from './local';
import { type Choices, choicesFor, localBlock, playPath, SETUP, setupFor } from './model';
import { RulesDialog } from './rules';
import { hasChoices, paced, RegroupButton, SpeedRow } from './setup';
import { Stage } from './stage';

const BROKEN = 'Something went wrong in this game. Starting over usually helps.';

/** Plain words for a failure. Only messages written for players pass through. */
const explain = (e: unknown) => (e instanceof ApiFailure ? e.message : BROKEN);

/**
 * `offline` keeps the table to local practice. `onLost` may take over when an
 * online match can't open for lack of a connection. `embed` always opens a
 * match and keeps nothing.
 */
function useTable(
  game: GameDetail,
  offered: Source[],
  {
    offline = false,
    direct = false,
    embed = false,
    onLost,
  }: { offline?: boolean; direct?: boolean; embed?: boolean; onLost?: () => Promise<boolean> } = {},
) {
  const session = useSession();
  const { day } = session;
  // Signing back in after reconnecting mustn't restart an offline match.
  const actor = offline ? GUEST : session.actor;
  const lost = useRef(onLost);
  lost.current = onLost;
  const { manifest, slug } = game;
  const today = useRef(day);
  today.current = day;
  const [local] = useState(() => localSource(() => today.current, !embed));
  const open = usable(game, actor, offered, local);
  const hosts = open.filter((s): s is HostSource => !isLobby(s));
  const search = useSearch();
  const wanted = embed ? null : new URLSearchParams(search).get('mode');
  const asked = open.find((s) => s.id === wanted);
  const entry = !embed && hasEntry(game, offered, open);
  const usual = hosts.find((s) => !s.linked);
  const source: HostSource | undefined =
    asked && !isLobby(asked) ? asked : entry && !direct ? undefined : usual;
  const choosing = entry && !source;
  const online = !!source && source !== local;

  // Choices are read when a match opens, so editing them never restarts one.
  const [turn, setTurn] = useState(0);
  // A group changed during a match carries into the next one.
  const carried = useRef<Partial<Choices> | null>(null);
  const next = useRef<boolean | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [closed, setClosed] = useState<Unavailable | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  // Starts the match that waits while a newcomer reads the rules.
  const [held, setHeld] = useState<{ start: () => void } | null>(null);
  // True once a match is sure to open, so its files can download meanwhile.
  const [coming, setComing] = useState(false);
  const watching = useRef<(from: 'rules' | 'view', error: Error) => void>(() => {});

  useEffect(() => {
    const fresh = next.current ?? (!embed && wantsFresh());
    let made: MatchHost | undefined;
    let live = true;
    const seen = source && !offline ? watchers.flatMap((w) => w(game, source.id, actor) ?? []) : [];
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
    setHeld(null);
    setComing(false);
    if (!source) {
      next.current = null;
      entered();
      return;
    }
    const saved = carried.current ?? recall<Choices>(setupKey(slug));
    const setup = setupFor(choicesFor(manifest, saved, online));
    const query = new URLSearchParams(search);
    // Kept until the answer arrives, so a repeated effect asks the same.
    next.current = fresh;
    entered();
    const prepare = () => {
      source.prepare?.(game);
      setComing(true);
    };
    const begin = () => {
      setComing(true);
      const start = () => {
        for (const w of seen) w.begin?.();
        return source.open(game, { ...setup, fresh, query, onError: fail });
      };
      const gate =
        source === local && !offline && !embed ? admit(game, actor, today.current) : null;
      return (gate ? gate.then(start) : start()).then(
        (o) => {
          if (!live) return o.host.close();
          next.current = null;
          made = o.host;
          for (const w of seen) {
            const off = w.open?.(o.host);
            if (off) offs.push(off);
          }
          setOpened(o);
        },
        async (e) => {
          if (!live) return;
          next.current = null;
          if (e instanceof Unavailable) return setClosed(e);
          if (source !== local && lost.current && unreachable(e) && (await lost.current())) return;
          fail(e);
        },
      );
    };
    // No match, and so no clock, starts until a newcomer has read the rules.
    if (embed || !isNewcomer(game)) void begin();
    else
      void needsRules(source, game, { fresh, query }).then((needed) => {
        if (!live) return;
        if (!needed) return void begin();
        let waiting = true;
        prepare();
        setHeld({
          start() {
            if (!live || !waiting) return;
            waiting = false;
            setHeld(null);
            void begin();
          },
        });
      });
    return () => {
      live = false;
      for (const off of offs) off();
      made?.close();
    };
  }, [game, source, search, turn, actor.id]);

  const modes: Mode[] = open
    .filter((s) => isLobby(s) || !s.linked)
    .map(({ id, label, ranks }) => ({ id, label, ranks }));
  const again = (isNew: boolean) => {
    next.current = isNew;
    setTurn((n) => n + 1);
  };
  const restart = () => again(true);
  const slot: GameSlot = {
    game,
    host: opened?.host ?? null,
    mode: source?.id ?? (choosing ? SETUP : LOCAL),
    modes,
    setMode(id) {
      if (id === source?.id) return;
      next.current = null;
      navigate(playPath(slug, id), true);
    },
  };
  return {
    slot,
    open,
    entry,
    choosing,
    lobby: asked && isLobby(asked) ? asked.id : undefined,
    back: source?.linked?.(game, new URLSearchParams(search)),
    online,
    frame: opened?.frame ?? game.frame,
    version: opened?.version ?? game.version,
    failed,
    closed,
    start: held?.start,
    ahead: held ? ('quiet' as const) : coming ? ('wait' as const) : undefined,
    none: !source && !choosing,
    editable: entry && !!source && !source.card && !source.linked && hasChoices(manifest, online),
    again: opened && opened.again !== false ? restart : undefined,
    regroup:
      opened && manifest.group && !failed
        ? (plain = false) => (
            <RegroupButton
              manifest={manifest}
              host={opened.host}
              plain={plain}
              onChanged={({ group, settings }) => {
                const now = choicesFor(manifest, { group, settings });
                if (embed) carried.current = now;
                else remember(setupKey(slug), now);
              }}
            />
          )
        : undefined,
    retry: () => again(false),
    // Starting over after a failure leaves the broken match behind.
    recover: () => again(source === local),
    fail: (reason: string) => {
      if (reason === FRAME_LOST) return setFailed(reason);
      if (source === local && !embed) drop(slug);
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
  if (hasAccount(actor) || !signIn)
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

  // A link to a match opens one, even when that mode is out of reach offline.
  const search = useSearch();
  const linked = offline && new URLSearchParams(search).has('mode');
  const t = useTable(game, offline ? NONE : sources, {
    offline,
    direct: !!copy || linked,
    onLost: fallBack,
  });
  const { manifest } = game;
  const { slot } = t;
  const { host, mode, modes, setMode } = slot;
  const boards = manifest.boards.length > 0;
  const other = modes.find((m) => m.id !== mode);
  const spareMode = modes.find((m) => m.id === LOCAL);
  const home = { to: playPath(game.slug), label: 'Back' };
  const inside = t.back ?? (t.entry && !t.choosing && !copy ? home : null);
  useStepBack(inside && (() => navigate(inside.to, true)));
  useEffect(() => {
    if (!host) return;
    played(game.slug);
    if (!offline && !game.private) keepRecent(game.slug);
  }, [host]);

  useEffect(() => {
    if (!started && localBlock(loaded)) void recheck(loaded.slug);
  }, [loaded]);

  const cutOff = !offline && !!away;
  const [spare, setSpare] = useState<GameDetail | null>(null);
  useEffect(() => {
    if (!cutOff || t.none || t.choosing) return;
    // Practice already under way carries on.
    if (!t.online) return setCopy(loaded);
    let live = true;
    practice().then((found) => live && setSpare(found));
    return () => {
      live = false;
    };
  }, [cutOff, t.online, t.none, t.choosing]);

  const match: MatchSlot | null =
    offline || t.none || t.choosing || t.closed || t.failed || t.start
      ? null
      : { ...slot, version: t.version, again: t.again };
  const speeds = !!host && paced(manifest) && host.get().seats.some((s) => s.bot);

  return (
    <GameLayout
      game={game}
      back={inside ?? backFromHere()}
      setup={t.choosing}
      version={t.version}
      offline={offline}
      scores={boards && !offline}
      intro={t.start ? { action: 'Start playing', done: t.start } : null}
      primary={
        <>
          {match && <Slot name="match.bar" props={match} />}
          {t.again && !t.failed && <BarButton icon="restart" label="Restart" onClick={t.again} />}
        </>
      }
      secondary={t.regroup?.()}
      extra={
        <>
          {!t.entry && !t.none && <Slot name="setup.actions" props={slot} off={offline} />}
          {!t.choosing && <Slot name="game.staff" props={slot} off={offline} />}
        </>
      }
      details={
        <>
          {boards && <Slot name="game.boards" props={slot} off={offline} />}
          <Section title="Preferences" aside="For every game" optional>
            <div className="options">
              {speeds && <SpeedRow />}
              {match && <Slot name="game.preferences" props={match} />}
              <Slot name="game.display" props={{}} />
            </div>
          </Section>
          <About
            game={game}
            brief={t.choosing}
            actions={<Slot name="game.actions" props={slot} off={offline} />}
          >
            <Slot name="game.about" props={slot} off={offline} />
          </About>
          <Slot name="game.more" props={slot} off={offline} />
        </>
      }
    >
      <div className="play-top">
        {offline && !t.none && (
          <div className="play-banner" role="status">
            {back ? (
              <Strip end={<TextButton onClick={rejoin}>Go online</TextButton>}>
                You're back online.
              </Strip>
            ) : (
              <Strip end={boards ? 'Not ranked' : 'On this device'}>Playing offline</Strip>
            )}
          </div>
        )}
        {cutOff && t.online && (
          <div className="play-banner" role="status">
            <Strip
              end={
                spare ? (
                  <TextButton onClick={() => setCopy(spare)}>Play offline</TextButton>
                ) : (
                  'Reconnect to keep playing'
                )
              }
            >
              You're offline
            </Strip>
          </div>
        )}
        {!offline && !cutOff && !t.choosing && filled('game.banner') && (
          <div className="play-banner">
            <Slot name="game.banner" props={slot} />
          </div>
        )}
      </div>
      {t.none ? (
        <Blocked game={game} offline={offline} />
      ) : t.choosing ? (
        <Entry
          key={t.lobby ?? ''}
          slot={slot}
          offered={offline ? NONE : sources}
          open={t.open}
          offline={offline}
          lobby={t.lobby}
        />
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
            ) : t.closed.upgrade === 'games.daily' ? (
              <ButtonLink kind="secondary" to="/">
                Back to all games
              </ButtonLink>
            ) : t.back ? (
              <ButtonLink to={t.back.to} steps={t.back.steps}>
                {t.back.more}
              </ButtonLink>
            ) : t.entry ? (
              <Button onClick={() => navigate(home.to)}>Choose another game</Button>
            ) : (
              other && (
                <Button onClick={() => setMode(other.id)}>
                  {other.ranks === 'daily' ? CADENCE[cadenceOf(game.manifest)].label : other.label}
                </Button>
              )
            )
          }
        >
          {t.closed.message}
          {t.closed.upgrade && (
            <>
              {t.closed.message && ' '}
              <Slot name="upgrade" props={{ action: t.closed.upgrade }} off={offline} />
            </>
          )}
        </Notice>
      ) : (
        <>
          <Stage
            src={t.frame}
            ahead={t.ahead}
            offline={offline && (!!away || !seen.current)}
            title={manifest.name}
            teams={manifest.teams}
            host={host}
            failed={t.failed}
            onFail={t.fail}
            onRestart={t.again}
            onRetry={t.recover}
            action={
              t.back ? (
                <ButtonLink kind="secondary" to={t.back.to} steps={t.back.steps}>
                  {t.back.more}
                </ButtonLink>
              ) : (
                t.editable &&
                !copy && <Button onClick={() => navigate(home.to)}>Change settings</Button>
              )
            }
            extra={
              host && !offline && filled('game.result') ? (
                <Slot name="game.result" props={{ ...slot, host }} />
              ) : undefined
            }
            next={
              host && !offline && !cutOff && filled('game.next') ? (
                <Slot name="game.next" props={slot} />
              ) : undefined
            }
          />
          {match && <Slot name="match.dock" props={match} />}
        </>
      )}
    </GameLayout>
  );
}

const NONE: HostSource[] = [];

function Embedded({ game }: { game: GameDetail }) {
  const t = useTable(game, NONE, { embed: true });
  const full = playPath(game.slug);
  const [reading, setReading] = useState(false);
  const sideways = useSideways(playsSideways(game.manifest));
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
      <main className="play-main" data-room data-sideways={sideways || undefined}>
        <Sideways value={sideways}>
          <Stage
            src={src.href}
            ahead={t.ahead}
            title={game.manifest.name}
            teams={game.manifest.teams}
            host={t.slot.host}
            failed={t.failed}
            onFail={t.fail}
            onRestart={t.again}
            onRetry={t.retry}
          />
        </Sideways>
      </main>
      <footer className="embed-foot" data-room-below>
        {t.regroup?.(true)}
        {hasRules(game) && (
          <button type="button" aria-haspopup="dialog" onClick={() => setReading(true)}>
            <Icon name="rules" size={14} />
            Rules
          </button>
        )}
        <SoundButton plain />
        <a href={full} target="_blank" rel="noopener">
          <Logo size={18} />
          Open on Zolvery
        </a>
      </footer>
      {reading && <RulesDialog game={game} onClose={() => setReading(false)} />}
    </>
  );
}

const gameAt = (slug: string) => `/games/${encodeURIComponent(slug)}`;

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
  const game = useLoad(slug, () => apiOrStored<GameDetail>(gameAt(slug)));
  const missing =
    game.status === 'error' &&
    game.error instanceof ApiFailure &&
    game.error.offline &&
    !outsideApp(game.error);
  const { retry } = game;
  useEffect(() => {
    if (missing && !offline) retry();
  }, [missing, offline, retry]);
  const locked = (missing || (game.status === 'ready' && game.data.offline)) && offlineLock();
  if (locked)
    return frame(
      <Notice title="You're offline" action={away}>
        {lockedWords(locked)}
      </Notice>,
    );
  if (missing && (game.error as ApiFailure).status === ONLINE_ONLY)
    return frame(<NeedsConnection action={away} />);
  if (missing)
    return frame(
      <Notice title="Not saved for offline" action={away}>
        Connect to the internet to play this game. Games you play are kept here for next time.
      </Notice>,
    );
  if (game.status === 'error') {
    if (outsideApp(game.error)) return frame(<Outside />);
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
  <WithGame slug={params.slug} frame={(body) => <Page back={BACK}>{body}</Page>} away={<WayOut />}>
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
    {(game) =>
      bare(
        game.private ? (
          <Notice title="Game not found">It may have been removed, or the link is wrong.</Notice>
        ) : (
          <Embedded game={game} />
        ),
      )
    }
  </WithGame>
);

export default defineFeature({
  routes: [
    { path: '/play/:slug', component: Play, reads: ({ slug }) => gameAt(slug) },
    { path: '/embed/:slug', component: Embed, reads: ({ slug }) => gameAt(slug) },
  ],
});
