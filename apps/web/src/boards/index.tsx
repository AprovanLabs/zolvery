import { useEffect, useRef, useState } from 'react';
import type { GameDetail, Today } from 'zolvery/platform';
import { api, useApi, useLoad, useSession } from '../app/api';
import { defineFeature, type Slots } from '../app/features';
import { Link, type Params } from '../app/router';
import { Load, Notice, Page, Section } from '../app/ui';
import { Boards, SignIn } from './Board';
import { ContentPage, suppliesContent } from './Content';
import { plural } from './format';
import { History } from './History';
import { liveSources } from './live';
import './boards.css';

function todayLine(t: Today, signedIn: boolean) {
  if (!t.available) return 'Nothing to play today.';
  const left = t.attempts - t.used;
  if (!signedIn) return `${plural(t.attempts, 'attempt')} a day.`;
  if (t.match?.status === 'open')
    return left
      ? `In progress, with ${plural(left, 'more attempt')} after this.`
      : 'Your match is in progress.';
  if (!left) return t.attempts === 1 ? "You've played today." : "You've used today's attempts.";
  return `${plural(left, 'attempt')} left today.`;
}

function TodayStatus({ game, version }: { game: GameDetail; version: number }) {
  const { actor } = useSession();
  const path = `/games/${encodeURIComponent(game.slug)}/today`;
  const loaded = useLoad(`${path}@${version}.${actor.id}`, () => api<Today>(path), { keep: true });
  return (
    <Section title="Daily match">
      <Load of={loaded}>
        {(t) => (
          <>
            <p className="board-note">
              {todayLine(t, !!actor.id)}{' '}
              {suppliesContent(actor, game) && (
                <Link className="board-link" to={`/boards/${game.slug}/content`}>
                  Daily content
                </Link>
              )}
            </p>
            {!game.manifest.boards.length && <SignIn>Sign in to play</SignIn>}
          </>
        )}
      </Load>
    </Section>
  );
}

function Panel({ game, host }: Slots['game.panel']) {
  const [version, setVersion] = useState(0);
  const last = useRef(host);
  useEffect(() => {
    if (last.current !== host) {
      last.current = host;
      if (host) setVersion((v) => v + 1);
    }
    if (!host) return;
    let over = !!host.get().result;
    return host.subscribe(() => {
      if (!over && host.get().result) setVersion((v) => v + 1);
      over = !!host.get().result;
    });
  }, [host]);
  const { boards, daily } = game.manifest;
  if (!boards.length && !daily) return null;
  return (
    <div className="boards-panel">
      {boards.length > 0 && (
        <Boards game={game} compact version={version}>
          <p className="board-more">
            <Link className="board-link" to={`/boards/${game.slug}`}>
              Full leaderboard
            </Link>
          </p>
        </Boards>
      )}
      {daily && <TodayStatus game={game} version={version} />}
    </div>
  );
}

function BoardsPage({ params }: { params: Params }) {
  const game = useApi<GameDetail>(`/games/${encodeURIComponent(params.slug)}`);
  const back = { to: `/play/${encodeURIComponent(params.slug)}`, label: 'Back to game' };
  if (game.status !== 'ready')
    return (
      <Page back={back}>
        <Load of={game}>{() => null}</Load>
      </Page>
    );
  const g = game.data;
  return (
    <Page title={g.manifest.name} icon={g.icon} back={back}>
      {g.manifest.boards.length ? (
        <main className="boards-page">
          <Boards game={g} />
        </main>
      ) : (
        <Notice title="No leaderboards">This game doesn't keep scores.</Notice>
      )}
    </Page>
  );
}

export default defineFeature({
  routes: [
    { path: '/boards/:slug', component: BoardsPage },
    { path: '/boards/:slug/content', component: ContentPage },
  ],
  slots: {
    'game.panel': [{ order: 0, component: Panel }],
    'profile.section': [{ order: 0, component: History }],
  },
  sources: liveSources,
});
