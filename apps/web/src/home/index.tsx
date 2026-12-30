import { useState } from 'react';
import { type GameSummary, isPublic, LENGTHS, TAGS } from 'zolvery/platform';
import { apiOrStored, useLoad, useSession } from '../app/api';
import { defineFeature } from '../app/features';
import { plural } from '../app/format';
import { Slot, sources } from '../app/registry';
import { Link, navigate, useSearch } from '../app/router';
import {
  BarButton,
  Button,
  ButtonLink,
  Chips,
  ChoiceRow,
  Dialog,
  GameIcon,
  Icon,
  Load,
  Notice,
  optionsOf,
  Page,
  Section,
  SwitchRow,
  Tabs,
  TextButton,
} from '../app/ui';
import { fold } from '../discovery/model';
import { GameRows } from '../discovery/rows';
import { useTaste } from '../discovery/taste';
import { DayLeft } from '../play/layout';
import { recentGames } from '../play/memory';
import { playPath } from '../play/model';
import {
  active,
  arrange,
  type Browse,
  browse,
  browsePath,
  browsing,
  byline,
  COUNTS,
  choices,
  MANY,
  quick,
  readBrowse,
  SORTS,
  type Sort,
  SWITCHES,
  search,
} from './shelves';
import './home.css';

const status = (game: GameSummary) => <Slot name="home.game" props={{ game }} />;

/** Changes what is browsed. Leaving the shelves adds a step back; later changes don't. */
function go(next: Browse) {
  navigate(browsePath(next), browsing(readBrowse(location.search)), true);
}

const SeeAll = ({ to, of }: { to: Browse; of: string }) => (
  <Link className="text-link" to={browsePath(to)} aria-label={`See all: ${of}`}>
    See all
  </Link>
);

function Featured({ game }: { game: GameSummary }) {
  return (
    <div className="featured">
      <div className="featured-head">
        <GameIcon src={game.icon} name={game.manifest.name} size={56} />
        <div>
          <div className="featured-title">
            <h3>{game.manifest.name}</h3>
            <span className="featured-status">{status(game)}</span>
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

/** The browse without anything the Filter control sets. */
const unfiltered = (b: Browse): Browse => ({
  q: b.q,
  category: b.category,
  collection: b.collection,
  remixes: b.remixes,
});

function Filters({ games, b, onClose }: { games: GameSummary[]; b: Browse; onClose: () => void }) {
  const taste = useTaste();
  const c = choices(games);
  const n = browse(games, b).games.length;
  const sorts: { value: Sort | 'best'; label: string }[] = optionsOf(SORTS);
  if (b.q?.trim()) sorts.unshift({ value: 'best', label: 'Best match' });
  const pick = <K extends 'players' | 'length' | 'tag'>(
    key: K,
    title: string,
    options: { value: NonNullable<Browse[K]>; label: string }[],
  ) =>
    options.length > 0 && (
      <Chips
        label={title}
        title={title}
        options={options}
        on={(v) => b[key] === v}
        onToggle={(v) => go({ ...b, [key]: b[key] === v ? undefined : v })}
      />
    );
  const set = active(b).length > 0 || !!b.sort;
  return (
    <Dialog title="Filter games" onClose={onClose}>
      <div className="filter-form">
        <ChoiceRow
          label="Sort by"
          value={b.sort ?? (b.q?.trim() ? 'best' : 'popular')}
          options={sorts}
          onChange={(s) => go({ ...b, sort: s === 'best' ? undefined : s })}
        />
        {pick('players', 'Players', optionsOf(COUNTS, c.counts))}
        {pick('length', 'Play time', optionsOf(LENGTHS, c.lengths))}
        {c.switches.length > 0 && (
          <div>
            {c.switches.map((s) => (
              <SwitchRow
                key={s}
                label={SWITCHES[s]}
                on={!!b[s]}
                onChange={(on) => go({ ...b, [s]: on ? true : undefined })}
              />
            ))}
          </div>
        )}
        {pick('tag', 'Style', optionsOf(TAGS, c.tags))}
        {taste.dismissed.length > 0 && (
          <p className="hint">
            {plural(taste.dismissed.length, 'game')} left out of suggestions.{' '}
            <TextButton onClick={() => taste.restore()}>
              Suggest {taste.dismissed.length === 1 ? 'it' : 'them'} again
            </TextButton>
          </p>
        )}
        <div className="actions filter-end">
          {set && (
            <Button kind="quiet" onClick={() => go(unfiltered(b))}>
              Clear all
            </Button>
          )}
          <Button kind="primary" onClick={onClose}>
            {n ? `Show ${plural(n, 'game')}` : 'No games match'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function Bar({ games, b }: { games: GameSummary[]; b: Browse }) {
  const [open, setOpen] = useState(false);
  if (games.length <= MANY) return null;
  const tabs = quick(games, b);
  const n = active(b).length;
  return (
    <div className="filters">
      {tabs.length > 0 && (
        <Tabs
          label="Filter games"
          scroll
          tabs={tabs}
          value={tabs.find((t) => t.is(b))?.id ?? 'all'}
          onChange={(id) => go(tabs.find((t) => t.id === id)!.to(b))}
        />
      )}
      <Button
        kind="quiet"
        className="filter-open"
        aria-haspopup="dialog"
        aria-label={n ? `Filter, ${n} on` : 'Filter'}
        onClick={() => setOpen(true)}
      >
        <Icon name="filter" />
        Filter
        {n > 0 && <b>{n}</b>}
      </Button>
      {open && <Filters games={games} b={b} onClose={() => setOpen(false)} />}
    </div>
  );
}

function Results({ games, b, clear }: { games: GameSummary[]; b: Browse; clear: () => void }) {
  const found = browse(games, b);
  const q = b.q?.trim();
  const tabs = quick(games, b);
  const inRow = (without: Browse) => tabs.some((t) => t.id !== 'all' && t.is(b) && !t.is(without));
  const chips = active(b).filter((a) => !inRow(a.without));
  if (b.sort && b.sort !== 'popular')
    chips.unshift({ label: SORTS[b.sort], without: { ...b, sort: undefined } });
  const root = b.remixes && games.find((g) => g.slug === b.remixes);
  const scope = b.remixes ? (root ? `Remixes of ${root.manifest.name}` : 'Remixes') : b.collection;
  const count = plural(found.games.length, 'game');
  const narrowed = chips.length > 0 || active(b).length > 0 || !!b.category;
  return (
    <>
      {chips.length > 0 && (
        <div className="chips chosen">
          {chips.map((c) => (
            <button
              key={c.label}
              type="button"
              aria-label={`Remove ${c.label}`}
              onClick={() => go(c.without)}
            >
              {c.label}
              <Icon name="close" size={13} />
            </button>
          ))}
        </div>
      )}
      {found.games.length ? (
        <Section
          title={scope || count}
          aside={
            (scope || (b.sort && !narrowed && !q)) && (
              <Link className="text-link" to="/">
                Back to all games
              </Link>
            )
          }
        >
          <GameRows
            games={found.games}
            status={status}
            detail={(g) => byline(g, found.count.get(g.slug))}
          />
        </Section>
      ) : (
        <Notice
          title="No games found"
          action={
            narrowed || scope ? (
              <Button onClick={() => go({ q: b.q })}>Clear filters</Button>
            ) : (
              <Button onClick={clear}>Clear search</Button>
            )
          }
        >
          {q
            ? narrowed || scope
              ? `Nothing here matches “${q}”.`
              : `Nothing matches “${q}”.`
            : 'Try fewer filters.'}
        </Notice>
      )}
    </>
  );
}

function Shelves({ games }: { games: GameSummary[] }) {
  const { day } = useSession();
  const taste = useTaste();
  const [recent] = useState(recentGames);
  const [dropped, setDropped] = useState<GameSummary | null>(null);
  const { count } = fold(games);
  const s = arrange(games, day, recent, sources.length > 0, {
    skip: taste.skip,
  });
  if (!s.lead) return null;
  const rows = (list: GameSummary[]) => (
    <GameRows games={list} status={status} detail={(g) => byline(g, count.get(g.slug))} />
  );
  const because = new Map(s.picks.map((p) => [p.game.slug, p.because.manifest.name]));
  return (
    <>
      <Section
        title={s.daily ? 'Today' : 'Featured'}
        aside={
          s.daily && (
            <>
              <DayLeft /> left
            </>
          )
        }
      >
        <Featured game={s.lead} />
        {s.today.length > 0 && rows(s.today)}
        {s.moreToday && (
          <Link className="more-link" to={browsePath({ daily: true })}>
            All daily games
            <Icon name="next" size={14} />
          </Link>
        )}
      </Section>
      {s.again.length > 0 && <Section title="Recently played">{rows(s.again)}</Section>}
      {(s.picks.length > 0 || dropped) && (
        <Section title="For you">
          {s.picks.length > 0 && (
            <GameRows
              games={s.picks.map((p) => p.game)}
              detail={(g) => `Because you played ${because.get(g.slug)}`}
              actions={(g) => (
                <button
                  type="button"
                  className="drop"
                  aria-label={`Not interested in ${g.manifest.name}`}
                  title="Not interested"
                  onClick={() => {
                    taste.dismiss(g.slug);
                    setDropped(g);
                  }}
                >
                  <Icon name="close" />
                </button>
              )}
            />
          )}
          {dropped && (
            <p className="hint dropped" role="status">
              We won't suggest {dropped.manifest.name} again.{' '}
              <TextButton
                onClick={() => {
                  taste.restore(dropped.slug);
                  setDropped(null);
                }}
              >
                Undo
              </TextButton>
            </p>
          )}
        </Section>
      )}
      {s.shelves.map((x) => (
        <Section
          key={x.title}
          title={x.title}
          aside={x.more && <SeeAll to={x.more} of={x.title} />}
        >
          {rows(x.games)}
        </Section>
      ))}
    </>
  );
}

function Catalog({
  games: all,
  offline,
  b,
  clear,
}: {
  games: GameSummary[];
  offline: boolean;
  b: Browse;
  clear: () => void;
}) {
  const games = all.filter(isPublic);
  const q = b.q?.trim();
  if (offline) {
    if (q) {
      const hits = search(games, q);
      return hits.length ? (
        <Section title={plural(hits.length, 'game')}>
          <GameRows games={hits} />
        </Section>
      ) : (
        <Notice title="No games found" action={<Button onClick={clear}>Clear search</Button>}>
          Nothing matches “{q}”.
        </Notice>
      );
    }
    return games.length ? (
      <Section title="Saved on this device">
        <GameRows games={games} />
      </Section>
    ) : (
      <Notice title="No games saved yet">
        Games you play while online are kept on this device, so you can play them offline.
      </Notice>
    );
  }
  if (!games.length)
    return (
      <>
        <Slot name="home.sections" props={{ games }} />
        <Notice title="No games yet">New games will show up here.</Notice>
      </>
    );
  return (
    <>
      {!q && <Slot name="home.sections" props={{ games }} />}
      <Bar games={games} b={b} />
      {browsing(b) ? <Results games={games} b={b} clear={clear} /> : <Shelves games={games} />}
    </>
  );
}

function Home() {
  const { offline } = useSession();
  const games = useLoad(`/games:${!!offline}`, () => apiOrStored<GameSummary[]>('/games'), {
    keep: true,
  });
  const b = readBrowse(useSearch());
  const [open, setOpen] = useState(!!b.q);
  const shown = open || !!b.q;
  const clear = () => {
    setOpen(false);
    if (b.q) go({ ...b, q: undefined });
  };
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
            aria-expanded={shown}
            onClick={() => (shown ? clear() : setOpen(true))}
          />
        )
      }
    >
      <main className="column home">
        <h1 className="sr-only">Zolvery games</h1>
        {shown && (
          <div className="search">
            <Icon name="search" />
            <input
              type="search"
              // biome-ignore lint/a11y/noAutofocus: opened by the search button.
              autoFocus
              aria-label="Search games"
              placeholder="Search games"
              maxLength={80}
              value={b.q ?? ''}
              onChange={(e) => {
                setOpen(true);
                go({ ...b, q: e.target.value || undefined });
              }}
              onKeyDown={(e) => e.key === 'Escape' && clear()}
            />
          </div>
        )}
        <Load of={games} loading={<Skeleton />}>
          {(list) => <Catalog games={list.data} offline={list.offline} b={b} clear={clear} />}
        </Load>
        {games.status === 'ready' && !b.q?.trim() && (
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
