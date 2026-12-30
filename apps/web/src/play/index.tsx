import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { can, type GameDetail, signInPath } from 'zolvery/platform';
import {
  createLocalHost,
  deriveSeed,
  isDaily,
  type MatchHost,
  newSeed,
  type Rules,
} from 'zolvery/runtime';
import { ApiFailure, useApi, useSession } from '../app/api';
import { defineFeature, type GameSlot, type Mode } from '../app/features';
import { fetchRules } from '../app/local';
import { filled, Slot, sources } from '../app/registry';
import type { Params } from '../app/router';
import { type HostSource, type Opened, Unavailable } from '../app/sources';
import { BarButton, Button, ButtonLink, Load, Notice, Page, Section, Tabs } from '../app/ui';
import { About, BACK, BoardNames, GameLayout } from './layout';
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
      const daily = isDaily(game.manifest, { seats, daily: false });
      // Everyone gets the same daily puzzle on their own device.
      const seed = daily ? await deriveSeed('zolvery.local', game.slug, day()) : newSeed();
      const config = { seed, day: day(), settings, seats, daily };
      return { host: await createLocalHost(await rules, game.manifest, config, { onError }) };
    },
  };
}

function useTable(game: GameDetail, offered: HostSource[]) {
  const { actor, day } = useSession();
  const { manifest } = game;
  const key = `setup.${game.slug}`;
  const today = useRef(day);
  today.current = day;
  const [local] = useState(() => localSource(() => today.current));
  const usable = can(actor, 'game.play', game)
    ? [...offered, local].filter((s) => s.offers(game, actor))
    : [];
  const [wanted, setWanted] = useState(() => new URLSearchParams(location.search).get('mode'));
  const source = usable.find((s) => s.id === wanted) ?? usable[0];
  const online = !!source && source !== local;

  const [saved, setSaved] = useState(() => recall<Choices>(key));
  const choices = useMemo(() => choicesFor(manifest, saved, online), [manifest, saved, online]);
  const setup = useMemo(() => setupFor(choices), [choices]);
  const [turn, setTurn] = useState({ n: 0, fresh: false });
  const [opened, setOpened] = useState<Opened | null>(null);
  const [closed, setClosed] = useState<Unavailable | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  // Kept while the next match loads, so controls don't flicker.
  const [fixed, setFixed] = useState<{ id: string; daily: boolean } | null>(null);

  useEffect(() => {
    let made: MatchHost | undefined;
    let live = true;
    const fail = (e: Error) => live && setFailed(explain(e));
    setFailed(null);
    setClosed(null);
    setOpened(null);
    source?.open(game, { ...setup, fresh: turn.fresh, onError: fail }).then(
      (o) => {
        if (!live) return o.host.close();
        made = o.host;
        setOpened(o);
        setFixed({ id: source.id, daily: o.host.get().daily === true });
      },
      (e) => (live && e instanceof Unavailable ? setClosed(e) : fail(e)),
    );
    return () => {
      live = false;
      made?.close();
    };
  }, [game, source, setup, turn, actor.id]);

  const modes: Mode[] = usable.map(({ id, label }) => ({ id, label }));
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
    editable: !!source && !closed && !daily && hasChoices(manifest, online),
    again: opened && opened.again !== false ? restart : undefined,
    retry: () => setTurn((t) => ({ n: t.n + 1, fresh: false })),
    choose(next: Choices) {
      remember(key, next);
      setSaved(next);
      setTurn((t) => ({ n: t.n + 1, fresh: true }));
    },
    fail: () => setFailed(BROKEN),
  };
}

const blockedBy = (game: GameDetail): { title: string; body: string; signIn?: boolean } =>
  game.hidden
    ? { title: 'This game is hidden', body: "Players can't see or play it right now." }
    : (localBlock(game) ?? { title: "This game isn't open yet", body: 'Check back soon.' });

function Blocked({ game }: { game: GameDetail }) {
  const { actor, signIn } = useSession();
  const why = blockedBy(game);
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

function Table({ game }: { game: GameDetail }) {
  const t = useTable(game, sources);
  const { manifest } = game;
  const { slot } = t;
  const { host, mode, modes, setMode } = slot;
  const boards = manifest.boards.length > 0;
  const other = modes.find((m) => m.id !== mode);
  useEffect(() => {
    if (host) played(game.slug);
  }, [host]);

  return (
    <GameLayout
      game={game}
      scores={boards && filled('game.boards')}
      primary={
        t.again && !t.failed && <BarButton icon="restart" label="Restart" onClick={t.again} />
      }
      actions={<Slot name="game.actions" props={slot} />}
      panel={
        <>
          {boards && (
            <Slot
              name="game.boards"
              props={slot}
              fallback={<BoardNames game={game} local={!t.none && !t.online} />}
            />
          )}
          <Slot name="game.panel" props={slot} />
          {(t.editable || filled('game.setup')) && (
            <Section title="This table">
              {t.editable && (
                <SetupForm
                  manifest={manifest}
                  value={t.choices}
                  onChange={t.choose}
                  online={t.online}
                />
              )}
              <div className="panel-extra">
                <Slot name="game.setup" props={{ ...slot, setup: t.setup }} />
              </div>
            </Section>
          )}
          <About game={game} />
        </>
      }
    >
      {modes.length > 1 && (
        <div className="play-modes-wrap">
          <Tabs label="Mode" tabs={modes} value={mode} onChange={setMode} />
        </div>
      )}
      {filled('game.banner') && (
        <div className="play-banner">
          <Slot name="game.banner" props={slot} />
        </div>
      )}
      {t.none ? (
        <Blocked game={game} />
      ) : t.closed ? (
        <Notice
          title={t.closed.title}
          action={other && <Button onClick={() => setMode(other.id)}>{other.label}</Button>}
        >
          {t.closed.message}
        </Notice>
      ) : (
        <Stage
          src={t.frame}
          title={manifest.name}
          host={host}
          failed={t.failed}
          onFail={t.fail}
          onRestart={t.again}
          onRetry={t.retry}
          extra={
            host && filled('game.result') ? (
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
  children: (game: GameDetail) => ReactNode;
}) {
  const game = useApi<GameDetail>(`/games/${encodeURIComponent(slug)}`);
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
  return children(game.data);
}

const Play = ({ params }: { params: Params }) => (
  <WithGame
    slug={params.slug}
    frame={(body) => <Page back={BACK}>{body}</Page>}
    away={<ButtonLink to="/">See all games</ButtonLink>}
  >
    {(game) => <Table game={game} />}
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
