import { useState } from 'react';
import type { GameSummary } from 'zolvery/platform';
import { useApi, useSession } from '../app/api';
import { defineFeature } from '../app/features';
import { Slot, sources } from '../app/registry';
import { Link } from '../app/router';
import {
  BarButton,
  Button,
  ButtonLink,
  GameIcon,
  Icon,
  Load,
  Notice,
  Page,
  Section,
} from '../app/ui';
import { DayLeft } from '../play/layout';
import { recentGames } from '../play/memory';
import { playPath } from '../play/model';
import { arrange, byline, search } from './shelves';
import './home.css';

function GameRow({ game }: { game: GameSummary }) {
  return (
    <li>
      <Link to={playPath(game.slug)} className="game-row">
        <GameIcon src={game.icon} />
        <span className="game-row-text">
          <span>{game.manifest.name}</span>
          <small>{byline(game)}</small>
        </span>
        <span className="game-row-status">
          <Slot name="home.game" props={{ game }} />
        </span>
        <Icon name="next" />
      </Link>
    </li>
  );
}

const Rows = ({ games }: { games: GameSummary[] }) => (
  <ul className="game-list">
    {games.map((g) => (
      <GameRow key={g.slug} game={g} />
    ))}
  </ul>
);

function Featured({ game }: { game: GameSummary }) {
  return (
    <div className="featured">
      <div className="featured-head">
        <GameIcon src={game.icon} size={56} />
        <div>
          <h3>{game.manifest.name}</h3>
          <p>{game.manifest.description || byline(game)}</p>
        </div>
      </div>
      <ButtonLink to={playPath(game.slug)}>Play</ButtonLink>
    </div>
  );
}

function Skeleton() {
  return (
    <div className="skeleton" role="status" aria-busy="true" aria-label="Loading">
      <i />
      <i />
      <i />
      <i />
    </div>
  );
}

function Catalog({ games }: { games: GameSummary[] }) {
  const { day } = useSession();
  const [recent] = useState(recentGames);
  const { lead, daily, today, shelves } = arrange(games, day, recent, sources.length > 0);
  if (!lead)
    return (
      <>
        <Slot name="home.sections" props={{ games }} />
        <Notice title="No games yet">New games will show up here.</Notice>
      </>
    );
  return (
    <>
      <Section
        title={daily ? 'Today' : 'Featured'}
        aside={
          daily && (
            <>
              <DayLeft /> left
            </>
          )
        }
      >
        <Featured game={lead} />
        {today.length > 0 && <Rows games={today} />}
      </Section>
      <Slot name="home.sections" props={{ games }} />
      {shelves.map((s) => (
        <Section key={s.title} title={s.title}>
          <Rows games={s.games} />
        </Section>
      ))}
    </>
  );
}

function Results({
  games,
  query,
  clear,
}: {
  games: GameSummary[];
  query: string;
  clear: () => void;
}) {
  const hits = search(games, query);
  if (!hits.length)
    return (
      <Notice title="No games found" action={<Button onClick={clear}>Clear search</Button>}>
        Nothing matches “{query.trim()}”.
      </Notice>
    );
  return (
    <Section title={hits.length === 1 ? '1 game' : `${hits.length} games`}>
      <Rows games={hits} />
    </Section>
  );
}

function Home() {
  const games = useApi<GameSummary[]>('/games');
  const [query, setQuery] = useState<string | null>(null);
  const searchable = games.status === 'ready' && games.data.length > 0;
  return (
    <Page
      narrow
      actions={
        searchable && (
          <BarButton
            icon="search"
            label="Search"
            compact
            aria-expanded={query !== null}
            onClick={() => setQuery(query === null ? '' : null)}
          />
        )
      }
    >
      <main className="home">
        <h1 className="sr-only">Zolvery games</h1>
        {query !== null && (
          <div className="search">
            <Icon name="search" />
            <input
              type="search"
              // biome-ignore lint/a11y/noAutofocus: opened by the search button.
              autoFocus
              aria-label="Search games"
              placeholder="Search games"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && setQuery(null)}
            />
          </div>
        )}
        <Load of={games} loading={<Skeleton />}>
          {(list) =>
            query?.trim() ? (
              <Results games={list} query={query} clear={() => setQuery(null)} />
            ) : (
              <Catalog games={list} />
            )
          }
        </Load>
      </main>
    </Page>
  );
}

export default defineFeature({
  routes: [{ path: '/', component: Home }],
  nav: [{ to: '/', label: 'Play', icon: 'home', order: -100 }],
});
