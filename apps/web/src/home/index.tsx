import { useState } from 'react';
import type { GameSummary } from 'zolvery/platform';
import { apiOrStored, useLoad, useSession } from '../app/api';
import { defineFeature } from '../app/features';
import { plural } from '../app/format';
import { Slot, sources } from '../app/registry';
import {
  BarButton,
  Button,
  ButtonLink,
  GameIcon,
  Icon,
  Load,
  Notice,
  Page,
  Row,
  Rows,
  Section,
  Tabs,
} from '../app/ui';
import { DayLeft } from '../play/layout';
import { recentGames } from '../play/memory';
import { playPath } from '../play/model';
import { arrange, byline, filters, search } from './shelves';
import './home.css';

function GameRows({ games, offline }: { games: GameSummary[]; offline?: boolean }) {
  return (
    <Rows>
      {games.map((game) => (
        <Row
          key={game.slug}
          to={playPath(game.slug)}
          icon={<GameIcon src={game.icon} name={game.manifest.name} lazy />}
          title={game.manifest.name}
          detail={byline(game)}
          status={!offline && <Slot name="home.game" props={{ game }} />}
        />
      ))}
    </Rows>
  );
}

function Featured({ game }: { game: GameSummary }) {
  return (
    <div className="featured">
      <div className="featured-head">
        <GameIcon src={game.icon} name={game.manifest.name} size={56} />
        <div>
          <div className="featured-title">
            <h3>{game.manifest.name}</h3>
            <span className="featured-status">
              <Slot name="home.game" props={{ game }} />
            </span>
          </div>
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

function Catalog({ games, offline }: { games: GameSummary[]; offline: boolean }) {
  const { day } = useSession();
  const [recent] = useState(recentGames);
  const [kind, setKind] = useState('all');
  if (offline)
    return games.length ? (
      <Section title="Saved on this device">
        <GameRows games={games} offline />
      </Section>
    ) : (
      <Notice title="No games saved yet">
        Games you play while online are kept on this device, so you can play them offline.
      </Notice>
    );
  const { lead, daily, today, shelves } = arrange(games, day, recent, sources.length > 0);
  if (!lead)
    return (
      <>
        <Slot name="home.sections" props={{ games }} />
        <Notice title="No games yet">New games will show up here.</Notice>
      </>
    );
  const kinds = filters(games);
  const chosen = kinds.find((k) => k.id === kind && k.id !== 'all');
  return (
    <>
      <Slot name="home.sections" props={{ games }} />
      {kinds.length > 0 && (
        <div className="filters">
          <Tabs
            label="Filter games"
            fit
            tabs={kinds.map((k) => ({ id: k.id, label: k.title }))}
            value={chosen?.id ?? 'all'}
            onChange={setKind}
          />
        </div>
      )}
      {chosen ? (
        <Section title={plural(chosen.games.length, 'game')}>
          <GameRows games={chosen.games} />
        </Section>
      ) : (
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
            {today.length > 0 && <GameRows games={today} />}
          </Section>
          {shelves.map((s) => (
            <Section key={s.title} title={s.title}>
              <GameRows games={s.games} />
            </Section>
          ))}
        </>
      )}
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
    <Section title={plural(hits.length, 'game')}>
      <GameRows games={hits} />
    </Section>
  );
}

function Home() {
  const { offline } = useSession();
  const games = useLoad(`/games:${!!offline}`, () => apiOrStored<GameSummary[]>('/games'), {
    keep: true,
  });
  const [query, setQuery] = useState<string | null>(null);
  const searchable = games.status === 'ready' && games.data.data.length > 0;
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
      <main className="column home">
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
              <Results games={list.data} query={query} clear={() => setQuery(null)} />
            ) : (
              <Catalog games={list.data} offline={list.offline} />
            )
          }
        </Load>
        {games.status === 'ready' && !query?.trim() && (
          <footer className="foot">
            <Slot name="home.footer" props={{ games: games.data.data }} />
          </footer>
        )}
      </main>
    </Page>
  );
}

export default defineFeature({
  routes: [{ path: '/', component: Home }],
  nav: [{ to: '/', label: 'Play', icon: 'home', order: -100 }],
});
