// Where a widget's game is chosen, in a browser or inside the Android app.
import { useEffect, useMemo } from 'react';
import { isWidgetId, type WidgetCatalog, type WidgetPairing } from 'zolvery/platform';
import { api, useApi, useLoad } from '../app/api';
import { returnTo, useSearch, wayBack } from '../app/router';
import { PAIRS, PLATFORM } from '../app/shell';
import { Choosing, GameIcon, Load, Notice, Page, Row, Rows, Section } from '../app/ui';
import type { GamePick } from '../discovery/rows';
import { Chooser, Skeleton, useGames } from '../home';
import { choices, chosenIn, chosenPath, readable, widgetPath } from './choices';
import { inviting, PAIRING } from './pairing';
import './widgets.css';

const TITLE = 'Choose a game';
const fromWidget = (path: string) => /^\/widget(\/[^/]+)?$/.test(path);

// An app catches the address itself. A browser opens the chosen widget.
const choosing = PLATFORM
  ? {}
  : {
      take(to: string) {
        const id = chosenIn(to);
        if (id) returnTo(widgetPath(id), fromWidget);
      },
    };

export function Picker() {
  const all = useApi<WidgetCatalog>('/widgets');
  // An app not yet connected offers the way to connect. Games show either way.
  const offer = useLoad('widget-offer', () =>
    PAIRS ? api<WidgetPairing>(PAIRING).catch(() => null) : Promise.resolve(null),
  );
  const catalog = useGames();
  const asked = new URLSearchParams(useSearch()).get('current');
  const current = isWidgetId(asked) ? asked : null;
  const pick = useMemo<GamePick>(
    () => ({ to: (g) => chosenPath(g.slug), chosen: current }),
    [current],
  );
  const waiting = catalog.status === 'loading' || offer.status === 'loading';
  const ready = all.status === 'ready' && !waiting;
  // A long list opens with the current game in view.
  useEffect(() => {
    if (ready)
      document.querySelector('.widget-picker [aria-current]')?.scrollIntoView({ block: 'nearest' });
  }, [ready]);

  return (
    <Page
      narrow
      title={TITLE}
      alone={!!PLATFORM}
      back={wayBack({ to: current ? widgetPath(current) : '/widget', label: 'Widget' }, (path) =>
        fromWidget(path) ? 'Widget' : null,
      )}
    >
      <main className="column home topic widget-picker">
        <header className="topic-head">
          {PLATFORM ? <h1>{TITLE}</h1> : <h2>{TITLE}</h2>}
          <p>Pick what your widget shows.</p>
        </header>
        <Load of={all} loading={<Skeleton />}>
          {({ games }) => {
            if (waiting) return <Skeleton />;
            const list = inviting(readable(games), offer.status === 'ready' ? offer.data : null);
            if (!list.length)
              return (
                <Notice title="No games right now">
                  There are no games to play as a widget. Check back soon.
                </Notice>
              );
            // Without the catalog, every game still shows with what the list says of it.
            const c = choices(list, catalog.status === 'ready' ? catalog.data.data : []);
            const before = c.sections.length > 0;
            return (
              <Choosing value={choosing}>
                <Chooser
                  games={c.games}
                  pick={pick}
                  title={c.title ?? (before ? 'Games' : undefined)}
                >
                  {c.sections.map((s) => (
                    <Section
                      key={s.games[0].slug}
                      title={s.title ?? 'Games'}
                      implied={!s.title && !c.games.length}
                    >
                      <Rows>
                        {s.games.map((g) => (
                          <Row
                            key={g.slug}
                            to={chosenPath(g.slug)}
                            chosen={g.slug === current}
                            icon={<GameIcon src={g.icon} name={g.name} lazy />}
                            title={g.name}
                            about={g.subtitle}
                          />
                        ))}
                      </Rows>
                    </Section>
                  ))}
                </Chooser>
              </Choosing>
            );
          }}
        </Load>
      </main>
    </Page>
  );
}
