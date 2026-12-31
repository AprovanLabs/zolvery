import { useState } from 'react';
import {
  type GameSummary,
  hasAccount,
  isPublic,
  LENGTHS,
  signInPath,
  TAGS,
} from 'zolvery/platform';
import { apiOrStored, useLoad, useSession } from '../app/api';
import { defineFeature } from '../app/features';
import { plural } from '../app/format';
import { recentGames } from '../app/memory';
import { filled, Slot, sources } from '../app/registry';
import { Link, navigate, type Params, useSearch } from '../app/router';
import {
  BarButton,
  Button,
  ButtonLink,
  ChipLinks,
  Chips,
  ChoiceRow,
  Dialog,
  GameIcon,
  Icon,
  Load,
  Missing,
  More,
  Notice,
  optionsOf,
  Page,
  RowButton,
  SearchField,
  Section,
  SwitchRow,
  Tabs,
  TextButton,
} from '../app/ui';
import { fold } from '../discovery/model';
import { GameRows } from '../discovery/rows';
import { useTaste } from '../discovery/taste';
import { useFavorites } from '../favorites/use';
import { backFromHere, DayLeft } from '../play/layout';
import { playPath } from '../play/model';
import { search, type Topic, topicAbout, topicName, topics } from './search';
import {
  active,
  arrange,
  type Browse,
  browse,
  browsePath,
  browsing,
  byline,
  COUNTS,
  categories,
  choices,
  kept,
  MANY,
  narrowing,
  offeredTags,
  pagePath,
  type Quick,
  quick,
  readBrowse,
  readPage,
  SORTS,
  type Sort,
  SWITCHES,
  topicOf,
} from './shelves';
import './home.css';

const status = (game: GameSummary) => <Slot name="home.game" props={{ game }} />;
// Asked while rendering, once every feature is known.
const actions = () =>
  filled('home.actions')
    ? (game: GameSummary) => <Slot name="home.actions" props={{ game }} />
    : undefined;

/**
 * Favorites as they were when this view opened, so that rows stay put while
 * the player changes them here.
 */
function useHeld(games: readonly string[], view: string) {
  const [held, setHeld] = useState({ view, games });
  if (held.view !== view) {
    setHeld({ view, games });
    return games;
  }
  return held.games;
}

/** Changes what is browsed. Leaving the shelves adds a step back; later changes don't. */
function go(next: Browse, page?: Topic) {
  if (page) navigate(pagePath(page, next), true, true);
  else navigate(browsePath(next), browsing(readBrowse(location.search)), true);
}

const linkTo = (t: Topic, count?: number) => ({ to: pagePath(t), label: topicName(t), count });
/** Tags offered under an empty search box, and in Filter before it unfolds. */
const FEW_TAGS = 6;
const SOME_TAGS = 10;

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
        {actions()?.(game)}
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
  like: b.like,
});

/** What the parts of the catalog share. */
interface View {
  games: GameSummary[];
  b: Browse;
  /** Favorites held for this view. */
  loved: readonly string[];
  /** The category or tag whose own page this is. */
  page?: Topic;
}

/** The filters set in the Filter control, leaving out what the page itself is about. */
const filtersOf = (b: Browse, page?: Topic) => active(page?.tag ? { ...b, tag: undefined } : b);

function Filters({ games, b, loved, page, onClose }: View & { onClose: () => void }) {
  const taste = useTaste();
  const [unfolded, setUnfolded] = useState(false);
  const c = choices(games, page);
  const change = (next: Browse) => go(next, page);
  const tags =
    unfolded || c.tags.length <= SOME_TAGS + 2
      ? c.tags
      : c.tags.filter((t, i) => i < SOME_TAGS || t === b.tag);
  const n = browse(games, b, loved).games.length;
  const mine = kept(games, loved).length > 0 || !!b.favorites;
  const sorts: { value: Sort | 'best'; label: string }[] = optionsOf(SORTS);
  if (b.q?.trim()) sorts.unshift({ value: 'best', label: 'Best match' });
  else if (b.favorites) sorts.unshift({ value: 'best', label: 'Last added' });
  else if (b.like) sorts.unshift({ value: 'best', label: 'Most alike' });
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
        onToggle={(v) => change({ ...b, [key]: b[key] === v ? undefined : v })}
      />
    );
  const set = filtersOf(b, page).length > 0 || !!b.sort;
  return (
    <Dialog title="Filter games" onClose={onClose}>
      <div className="filter-form">
        <ChoiceRow
          label="Sort by"
          value={b.sort ?? (b.q?.trim() || b.favorites || b.like ? 'best' : 'popular')}
          options={sorts}
          onChange={(s) => change({ ...b, sort: s === 'best' ? undefined : s })}
        />
        {pick('players', 'Players', optionsOf(COUNTS, c.counts))}
        {pick('length', 'Play time', optionsOf(LENGTHS, c.lengths))}
        {(c.switches.length > 0 || mine) && (
          <div>
            {mine && (
              <SwitchRow
                label="Favorites only"
                on={!!b.favorites}
                onChange={(on) => change({ ...b, favorites: on ? true : undefined })}
              />
            )}
            {c.switches.map((s) => (
              <SwitchRow
                key={s}
                label={SWITCHES[s]}
                on={!!b[s]}
                onChange={(on) => change({ ...b, [s]: on ? true : undefined })}
              />
            ))}
          </div>
        )}
        {!page?.tag && tags.length > 0 && (
          <div>
            {pick('tag', 'Tags', optionsOf(TAGS, tags))}
            {tags.length < c.tags.length && (
              <More onClick={() => setUnfolded(true)}>More tags</More>
            )}
          </div>
        )}
        {!page?.tag && pick('tag', 'Style', optionsOf(TAGS, c.styles))}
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
            <Button kind="quiet" onClick={() => change(page ? page : unfiltered(b))}>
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

/** Filters set that no choice in the row shows. */
const beside = (b: Browse, tabs: Quick[], page?: Topic) =>
  filtersOf(b, page).filter(
    (a) => !tabs.some((t) => t.id !== 'all' && t.is(b) && !t.is(a.without)),
  );

function FilterButton({ games, b, loved, page, n }: View & { n: number }) {
  const [open, setOpen] = useState(false);
  return (
    <>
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
      {open && (
        <Filters games={games} b={b} loved={loved} page={page} onClose={() => setOpen(false)} />
      )}
    </>
  );
}

function Bar({ games, b, loved }: View) {
  if (games.length <= MANY) return null;
  const tabs = quick(games, b, loved);
  const on = tabs.find((t) => t.is(b));
  // The Favorites tab speaks for itself, as categories do.
  const n = active(on?.id === 'favorites' ? { ...b, favorites: undefined } : b).length;
  return (
    <div className="filters">
      {tabs.length > 0 && (
        <Tabs
          label="Filter games"
          scroll
          tabs={tabs}
          value={on?.id ?? 'all'}
          onChange={(id) => go(tabs.find((t) => t.id === id)!.to(b))}
        />
      )}
      <FilterButton games={games} b={b} loved={loved} n={n} />
    </div>
  );
}

function Results({ games, b, loved, page, clear }: View & { clear?: () => void }) {
  const { actor, signIn } = useSession();
  const f = useFavorites();
  const found = browse(games, b, loved);
  const q = b.q?.trim();
  const tabs = page ? narrowing(games, page) : quick(games, b, loved);
  const chips = beside(b, tabs, page);
  const change = (next: Browse) => go(next, page);
  if (b.sort && b.sort !== 'popular')
    chips.unshift({ label: SORTS[b.sort], without: { ...b, sort: undefined } });
  const root = b.remixes && games.find((g) => g.slug === b.remixes);
  const like = b.like && games.find((g) => g.slug === b.like);
  const scope = b.remixes
    ? root
      ? `Remixes of ${root.manifest.name}`
      : 'Remixes'
    : b.like
      ? like
        ? `Games like ${like.manifest.name}`
        : 'Similar games'
      : b.collection || (b.favorites && !tabs.length ? 'Favorites' : undefined);
  const count = plural(found.games.length, 'game');
  const narrowed = chips.length > 0 || filtersOf(b, page).length > 0 || (!page && !!b.category);
  const groups = q && !narrowed && !scope ? topics(games, q) : [];
  const ways = q && !narrowed && !scope && !found.games.length ? categories(games) : [];
  if (page && !narrowed && !found.games.length)
    return (
      <Notice title="No games here yet" action={<ButtonLink to="/">See all games</ButtonLink>}>
        Check back soon.
      </Notice>
    );
  if (b.favorites && !kept(games, loved).length)
    return f.failed ? (
      <Notice
        title="Your favorites didn't load"
        action={<Button onClick={f.retry}>Try again</Button>}
      >
        Check your connection and try again.
      </Notice>
    ) : (
      <Notice
        title="No favorites yet"
        action={
          <ButtonLink kind="secondary" to="/">
            Browse games
          </ButtonLink>
        }
      >
        Tap the heart beside a game to keep it here.
      </Notice>
    );
  return (
    <>
      {chips.length > 0 && (
        <div className="chips chosen">
          {chips.map((c) => (
            <button
              key={c.label}
              type="button"
              aria-label={`Remove ${c.label}`}
              onClick={() => change(c.without)}
            >
              {c.label}
              <Icon name="close" size={13} />
            </button>
          ))}
        </div>
      )}
      <ChipLinks label="Matching groups" links={groups.map((g) => linkTo(g.topic, g.count))} />
      {found.games.length ? (
        <Section
          title={scope || count}
          aside={
            page
              ? games.length > MANY && (
                  <FilterButton games={games} b={b} loved={loved} page={page} n={chips.length} />
                )
              : (scope || (b.sort && !narrowed && !q)) && (
                  <Link className="text-link" to="/">
                    Back to all games
                  </Link>
                )
          }
        >
          <GameRows
            games={found.games}
            about={!!page}
            status={status}
            actions={actions()}
            detail={(g) => byline(g, found.count.get(g.slug))}
          />
          {b.favorites && signIn && !hasAccount(actor) && (
            <p className="hint dropped">
              Favorites are kept on this device.{' '}
              <Link className="text-link" to={signInPath(page ? pagePath(page, b) : browsePath(b))}>
                Sign in
              </Link>{' '}
              to have them everywhere.
            </p>
          )}
        </Section>
      ) : (
        <Notice
          title="No games found"
          action={
            narrowed || scope ? (
              <Button onClick={() => change(page ? page : { q: b.q })}>Clear filters</Button>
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
      {ways.length > 0 && (
        <Section title="Or browse a category">
          <ChipLinks label="Categories" links={ways.map((category) => linkTo({ category }))} />
        </Section>
      )}
    </>
  );
}

function Shelves({ games, loved }: Omit<View, 'b'>) {
  const { day } = useSession();
  const taste = useTaste();
  const [recent] = useState(recentGames);
  const [dropped, setDropped] = useState<GameSummary | null>(null);
  const { count } = fold(games);
  const s = arrange(games, day, recent, sources.length > 0, {
    skip: taste.skip,
    favorites: loved,
  });
  if (!s.lead) return null;
  const rows = (list: GameSummary[]) => (
    <GameRows
      games={list}
      status={status}
      actions={actions()}
      detail={(g) => byline(g, count.get(g.slug))}
    />
  );
  const because = new Map(
    s.picks.map((p) => [
      p.game.slug,
      p.favorite
        ? `Because you favorited ${p.because.manifest.name}`
        : `Because you played ${p.because.manifest.name}`,
    ]),
  );
  return (
    <>
      {s.favorites && (
        <Section
          title={s.favorites.title}
          aside={s.favorites.more && <SeeAll to={s.favorites.more} of={s.favorites.title} />}
        >
          {rows(s.favorites.games)}
        </Section>
      )}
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
              detail={(g) => because.get(g.slug)}
              actions={(g) => (
                <>
                  {actions()?.(g)}
                  <RowButton
                    icon="close"
                    label={`Not interested in ${g.manifest.name}`}
                    hint="Not interested"
                    onClick={() => {
                      taste.dismiss(g.slug);
                      setDropped(g);
                    }}
                  />
                </>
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
  searching,
}: {
  games: GameSummary[];
  offline: boolean;
  b: Browse;
  clear: () => void;
  searching: boolean;
}) {
  const games = all.filter(isPublic);
  const q = b.q?.trim();
  const f = useFavorites(all);
  // Typing a search keeps the same view.
  const held = useHeld(
    f.games,
    `${f.who}:${f.ready}:${f.failed}:${browsePath({ ...b, q: undefined })}`,
  );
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
  if (!f.ready) return <Skeleton />;
  // Games favorited since this view opened join the list of favorites.
  const loved = b.favorites ? [...f.games.filter((s) => !held.includes(s)), ...held] : held;
  const offered = loved.length ? loved : f.games;
  const ideas = searching && !browsing(b) ? offeredTags(games).slice(0, FEW_TAGS) : [];
  return (
    <>
      <ChipLinks label="Popular tags" links={ideas.map((tag) => linkTo({ tag }))} />
      {!q && <Slot name="home.sections" props={{ games }} />}
      <Bar games={games} b={b} loved={offered} />
      {browsing(b) ? (
        <Results games={games} b={b} loved={loved} clear={clear} />
      ) : (
        <Shelves games={games} loved={loved} />
      )}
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
          <SearchField
            autoFocus
            label="Search games"
            value={b.q ?? ''}
            onChange={(q) => {
              setOpen(true);
              go({ ...b, q: q || undefined });
            }}
            onKeyDown={(e) => e.key === 'Escape' && clear()}
          />
        )}
        <Load of={games} loading={<Skeleton />}>
          {(list) => (
            <Catalog
              games={list.data}
              offline={list.offline}
              b={b}
              clear={clear}
              searching={shown}
            />
          )}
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

function TopicGames({ all, page, b }: { all: GameSummary[]; page: Topic; b: Browse }) {
  const games = all.filter(isPublic);
  const f = useFavorites(all);
  const held = useHeld(f.games, `${f.who}:${f.ready}:${pagePath(page, b)}`);
  if (!f.ready) return <Skeleton />;
  const tabs = narrowing(games, page);
  return (
    <>
      {tabs.length > 0 && (
        <div className="topic-tabs">
          <Tabs
            label="Narrow the list"
            chips
            scroll
            tabs={tabs}
            value={tabs.find((t) => t.is(b))?.id ?? ''}
            onChange={(id) => go(tabs.find((t) => t.id === id)!.to(b), page)}
          />
        </div>
      )}
      <Results games={games} b={b} loved={held} page={page} />
    </>
  );
}

/** The page of one category or tag. */
function TopicPage({ params }: { params: Params }) {
  const { offline } = useSession();
  const games = useLoad(`/games:${!!offline}`, () => apiOrStored<GameSummary[]>('/games'), {
    keep: true,
  });
  const query = useSearch();
  const page = topicOf(params.topic);
  if (!page) return <Missing />;
  return (
    <Page narrow title={topicName(page)} back={backFromHere()}>
      <main className="column home topic">
        <header className="topic-head">
          <h2>{topicName(page)}</h2>
          <p>{topicAbout(page)}</p>
        </header>
        <Load of={games} loading={<Skeleton />}>
          {(list) => <TopicGames all={list.data} page={page} b={readPage(page, query)} />}
        </Load>
      </main>
    </Page>
  );
}

export default defineFeature({
  routes: [
    { path: '/', component: Home },
    { path: '/browse/:topic', component: TopicPage },
  ],
  nav: [{ to: '/', label: 'Play', icon: 'home', order: -100 }],
});
