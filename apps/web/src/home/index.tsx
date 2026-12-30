import type { GameSummary } from 'zolvery/platform';
import { useApi } from '../app/api';
import { defineFeature } from '../app/features';
import { Link } from '../app/router';
import { ButtonLink, GameIcon, Load, Notice, Page, Section } from '../app/ui';
import './home.css';

const players = ({ manifest: { seats } }: GameSummary) =>
  seats.min === seats.max
    ? `${seats.min} player${seats.min === 1 ? '' : 's'}`
    : `${seats.min}–${seats.max} players`;

function Home() {
  const games = useApi<GameSummary[]>('/games');
  return (
    <Page>
      <main className="home">
        <Load of={games}>
          {([first, ...rest]) =>
            first ? (
              <>
                <Section title="Featured">
                  <div className="featured">
                    <div className="featured-head">
                      <GameIcon src={first.icon} size={56} />
                      <div>
                        <h3>{first.manifest.name}</h3>
                        <p>{first.manifest.description}</p>
                      </div>
                    </div>
                    <ButtonLink to={`/play/${first.slug}`}>Play</ButtonLink>
                  </div>
                </Section>
                {rest.length > 0 && (
                  <Section title="Games">
                    {rest.map((g) => (
                      <Link key={g.slug} to={`/play/${g.slug}`} className="game-row">
                        <GameIcon src={g.icon} />
                        <span>
                          {g.manifest.name}
                          <small>{players(g)}</small>
                        </span>
                      </Link>
                    ))}
                  </Section>
                )}
              </>
            ) : (
              <Notice title="No games yet" />
            )
          }
        </Load>
      </main>
    </Page>
  );
}

export default defineFeature({ routes: [{ path: '/', component: Home }] });
