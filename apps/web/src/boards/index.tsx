import { type GameDetail, isJudged, readPlaceLink } from 'zolvery/platform';
import { isDay } from 'zolvery/runtime';
import { useApi, useSession } from '../app/api';
import { defineFeature } from '../app/features';
import { later } from '../app/later';
import type { Params } from '../app/router';
import { Load, Notice, Page } from '../app/ui';
import { playPath } from '../play/model';
import { Boards, SignIn } from './Board';
import { ContentPage } from './Content';
import { CasualHistory, History } from './History';
import { DAILY, liveSources } from './live';
import { Banner, ContentAction, HomeStatus, Outcome, PanelBoards } from './slots';
import { TodayCard } from './Today';
import './boards.css';

function BoardsPage({ params }: { params: Params }) {
  const { actor } = useSession();
  const game = useApi<GameDetail>(`/games/${encodeURIComponent(params.slug)}`);
  const back = { to: playPath(params.slug), label: 'Back to game' };
  if (game.status !== 'ready')
    return (
      <Page narrow back={back}>
        <Load of={game}>{() => null}</Load>
      </Page>
    );
  const g = game.data;
  const q = new URLSearchParams(location.search);
  const past = q.get('day');
  const shared = readPlaceLink(location.pathname, location.search)?.player;
  const votes = g.manifest.boards.some((b) => b.kind === 'votes');
  return (
    <Page narrow title={g.manifest.name} icon={g.icon} back={back}>
      {g.manifest.boards.length ? (
        <main className="column">
          {!g.hidden &&
            !(shared && shared !== actor.id) &&
            (g.manifest.boards.some(isJudged) ? (
              <SignIn label="Sign in">Join in</SignIn>
            ) : votes ? (
              <SignIn label="Sign in to vote">Join the vote</SignIn>
            ) : (
              <SignIn>Want a place here?</SignIn>
            ))}
          <Boards
            game={g}
            first={q.get('board')}
            vote={q.has('vote')}
            day={past && isDay(past) ? past : undefined}
            shared={shared}
          />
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
    { path: '/boards/:slug/content', component: ContentPage, webOnly: 'staff' },
  ],
  slots: {
    'home.game': [{ component: HomeStatus }],
    'game.actions': [{ component: ContentAction, webOnly: 'staff' }],
    'game.banner': [{ component: Banner }],
    'game.boards': [{ component: PanelBoards }],
    'game.result': [{ component: Outcome }],
    'preview.result': [{ component: later(() => import('./Rehearsal').then((m) => m.Rehearsal)) }],
    'profile.section': [{ component: History }],
    'account.section': [{ order: -10, component: CasualHistory }],
  },
  sources: liveSources.map((s) => (s.id === DAILY ? { ...s, card: TodayCard } : s)),
});
