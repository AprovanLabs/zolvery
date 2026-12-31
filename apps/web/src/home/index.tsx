import { type ReactNode, useState } from 'react';
import {
  CATEGORIES,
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
  CopyField,
  Dialog,
  GameIcon,
  Icon,
  Load,
  Missing,
  More,
  Notice,
  optionsOf,
  Page,
  Row,
  RowButton,
  Rows,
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
import { players, playPath } from '../play/model';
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
  extras,
  GROUPS_PATH,
  type Group,
  groups,
  kept,
  MANY,
  narrowing,
  offeredTags,
  overview,
  pagePath,
  type Quick,
  quick,
  readBrowse,
  readPage,
  SORTS,
  type Sort,
  type Spot,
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

const EVERY: Browse = { all: true };

/**
 * Changes what is browsed. Leaving the shelves adds a step back; later changes
 * don't. In a `long` catalog, dropping the last filter leaves every game listed.
 */
function go(next: Browse, page?: Topic, long = false) {
  if (page) navigate(pagePath(page, next), true, true);
  else {
    const to = long && !browsing({ ...next, all: undefined }) ? { ...next, ...EVERY } : next;
    navigate(browsePath(to), browsing(readBrowse(location.search)), true);
  }
}

const linkTo = (t: Topic, count?: number) => ({ to: pagePath(t), label: topicName(t), count });
/** Tags offered under an empty search box, and in Filter before it unfolds. */
const FEW_TAGS = 6;
const SOME_TAGS = 10;

const SeeAll = ({ to, of }: { to: Browse | string; of: string }) => (
  <Link
    className="text-link"
    to={typeof to === 'string' ? to : browsePath(to)}
    aria-label={`See all: ${of}`}
  >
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
  /** Opens the page's own Filter dialog, which outlives a change of layout. */
  onFilter?: () => void;
}

/** The filters set in the Filter control, leaving out what the page itself is about. */
const filtersOf = (b: Browse, page?: Topic) => active(page?.tag ? { ...b, tag: undefined } : b);

function Filters({ games, b, loved, page, onClose }: View & { onClose: () => void }) {
  const taste = useTaste();
  const [unfolded, setUnfolded] = useState(false);
  const c = choices(games, page);
  const change = (next: Browse) => go(next, page, true);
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
  const pick = <K extends 'category' | 'players' | 'length' | 'tag'>(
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
  const set = filtersOf(b, page).length > 0 || !!b.sort || (!page && !!b.category);
  return (
    <Dialog title="Filter games" onClose={onClose}>
      <div className="filter-form">
        <ChoiceRow
          label="Sort by"
          value={b.sort ?? (b.q?.trim() || b.favorites || b.like ? 'best' : 'popular')}
          options={sorts}
          onChange={(s) => change({ ...b, sort: s === 'best' ? undefined : s })}
        />
        {!page && pick('category', 'Category', optionsOf(CATEGORIES, c.categories))}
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

function FilterButton({
  games,
  b,
  loved,
  page,
  n,
  kind = 'quiet',
  onFilter,
}: View & { n: number; kind?: 'quiet' | 'secondary' }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        kind={kind}
        className="filter-open"
        aria-haspopup="dialog"
        aria-label={n ? `Filter, ${n} on` : 'Filter'}
        onClick={() => (onFilter ? onFilter() : setOpen(true))}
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

/** One row of quick choices below the search field. */
function Bar({ games, b, loved }: View) {
  const tabs = quick(games, b, loved);
  const on = tabs.find((t) => t.is(b));
  if (!tabs.length) return null;
  return (
    <div className="filters">
      <Tabs
        label="Filter games"
        scroll
        tabs={tabs}
        value={on?.id ?? 'all'}
        onChange={(id) => go(tabs.find((t) => t.id === id)!.to(b), undefined, true)}
      />
    </div>
  );
}

function Results({ games, b, loved, page, onFilter, clear }: View & { clear?: () => void }) {
  const { actor, signIn } = useSession();
  const f = useFavorites();
  const found = browse(games, b, loved);
  const q = b.q?.trim();
  const tabs = page ? narrowing(games, page) : quick(games, b, loved);
  const chips = beside(b, tabs, page);
  const long = games.length > MANY;
  const change = (next: Browse) => go(next, page, long);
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
                  <FilterButton
                    games={games}
                    b={b}
                    loved={loved}
                    page={page}
                    n={chips.length}
                    onFilter={onFilter}
                  />
                )
              : scope && (
                  <Link className="text-link" to={browsePath(long ? EVERY : {})}>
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

const Face = ({ group, size }: { group: Group; size: number }) => (
  <GameIcon src={group.face.icon} name={CATEGORIES[group.category]} size={size} />
);

function Spotlight({ spot }: { spot: Spot }) {
  const topic = { tag: spot.tag };
  const left = spot.count - spot.games.length;
  return (
    <Link className="spot" to={pagePath(topic)}>
      <div>
        <h3>{topicName(topic)}</h3>
        <p>{topicAbout(topic)}</p>
      </div>
      <span className="spot-icons" aria-hidden="true">
        {spot.games.map((g) => (
          <GameIcon key={g.slug} src={g.icon} name={g.manifest.name} lazy />
        ))}
        {left > 0 && <i>+{left}</i>}
      </span>
      <span className="spot-foot">
        <span>
          {plural(spot.count, 'game')} · {players({ seats: spot.players })}
        </span>
        <b>
          Browse
          <Icon name="next" size={14} />
        </b>
      </span>
    </Link>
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
        title={s.daily ? 'Today' : s.spot ? 'Start here' : 'Featured'}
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
      {s.groups.length > 0 && (
        <Section
          title="Browse"
          aside={
            <Link className="text-link" to={GROUPS_PATH}>
              All categories
            </Link>
          }
        >
          <nav className="groups" aria-label="Categories">
            {s.groups.map((g) => (
              <Link key={g.category} to={pagePath({ category: g.category })}>
                <Face group={g} size={48} />
                <span>
                  <b>{CATEGORIES[g.category]}</b>
                  <small>{plural(g.count, 'game')}</small>
                </span>
              </Link>
            ))}
          </nav>
        </Section>
      )}
      {s.spot && (
        <Section title="Featured">
          <Spotlight spot={s.spot} />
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
      {s.total > 0 && (
        <div className="every">
          <ButtonLink to={browsePath(EVERY)} kind="secondary">
            See all {s.total} games
          </ButtonLink>
        </div>
      )}
    </>
  );
}

function Catalog(props: Omit<Parameters<typeof Listing>[0], 'f'> & { field: ReactNode }) {
  const { games: all, offline, b, field } = props;
  const f = useFavorites(all);
  const games = all.filter(isPublic);
  const long = !offline && games.length > MANY;
  const on = long ? quick(games, b, f.games).find((t) => t.is(b)) : undefined;
  // The Favorites tab speaks for itself, as categories do.
  const n = active(on?.id === 'favorites' ? { ...b, favorites: undefined } : b).length;
  // The field keeps its place in the tree, so typing goes on while favorites load.
  return (
    <>
      {field && (
        <div className="finder">
          {field}
          {long && <FilterButton games={games} b={b} loved={f.games} n={n} kind="secondary" />}
        </div>
      )}
      <Listing games={all} offline={offline} b={b} clear={props.clear} f={f} />
    </>
  );
}

function Listing({
  games: all,
  offline,
  b,
  f,
  clear,
}: {
  games: GameSummary[];
  offline: boolean;
  b: Browse;
  clear: () => void;
  f: ReturnType<typeof useFavorites>;
}) {
  const games = all.filter(isPublic);
  const q = b.q?.trim();
  // Typing a search keeps the same view.
  const held = useHeld(
    f.games,
    `${f.who}:${f.ready}:${f.failed}:${browsePath({ ...b, q: undefined, all: undefined })}`,
  );
  if (offline) {
    if (q) {
      const hits = search(games, q);
      return (
        <>
          {hits.length ? (
            <Section title={plural(hits.length, 'game')}>
              <GameRows games={hits} />
            </Section>
          ) : (
            <Notice title="No games found" action={<Button onClick={clear}>Clear search</Button>}>
              Nothing matches “{q}”.
            </Notice>
          )}
        </>
      );
    }
    return (
      <>
        {games.length ? (
          <Section title="Saved on this device">
            <GameRows games={games} />
          </Section>
        ) : (
          <Notice title="No games saved yet">
            Games you play while online are kept on this device, so you can play them offline.
          </Notice>
        )}
      </>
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
  const long = games.length > MANY;
  const ideas = long && b.all && !browsing({ ...b, all: undefined }) ? offeredTags(games) : [];
  return (
    <>
      {long && browsing(b) && <Bar games={games} b={b} loved={offered} />}
      <ChipLinks
        label="Popular tags"
        links={ideas.slice(0, FEW_TAGS).map((tag) => linkTo({ tag }))}
      />
      {!q && !b.all && <Slot name="home.sections" props={{ games }} />}
      {browsing(b) ? (
        <Results games={games} b={b} loved={loved} clear={clear} />
      ) : (
        <Shelves games={games} loved={loved} />
      )}
    </>
  );
}

function useGames() {
  const { offline } = useSession();
  return useLoad(`/games:${!!offline}`, () => apiOrStored<GameSummary[]>('/games'), {
    keep: true,
  });
}

function Home() {
  const games = useGames();
  const b = readBrowse(useSearch());
  // Short and offline catalogs keep the field's state here. Long ones keep it in the address.
  const [open, setOpen] = useState(!!b.q);
  const [focus, setFocus] = useState(false);
  const list = games.status === 'ready' ? games.data : null;
  const long = !!list && !list.offline && list.data.filter(isPublic).length > MANY;
  const shown = long ? browsing(b) : open || !!b.q;
  if (focus && !shown) setFocus(false);
  const close = () => {
    setOpen(false);
    setFocus(false);
    if (long) navigate('/');
    else if (b.q) go({ ...b, q: undefined });
  };
  const clear = () => (long ? go({ ...b, q: undefined }, undefined, true) : close());
  const field = shown && (
    <SearchField
      autoFocus={!long || focus}
      label="Search games"
      value={b.q ?? ''}
      onChange={(q) => {
        setOpen(true);
        go({ ...b, q: q || undefined }, undefined, long);
      }}
      onKeyDown={(e) => e.key === 'Escape' && (long && b.q ? clear() : close())}
    />
  );
  return (
    <Page
      narrow
      actions={
        !!list?.data.length && (
          <BarButton
            icon="search"
            label="Search"
            compact
            aria-expanded={shown}
            onClick={() => {
              if (shown) return close();
              if (!long) return setOpen(true);
              setFocus(true);
              go(EVERY);
            }}
          />
        )
      }
    >
      <main className="column home">
        <h1 className="sr-only">Zolvery games</h1>
        {!list && field && <div className="finder">{field}</div>}
        <Load of={games} loading={<Skeleton />}>
          {(list) => (
            <Catalog games={list.data} offline={list.offline} b={b} clear={clear} field={field} />
          )}
        </Load>
        {list && !b.q?.trim() && (
          <footer className="foot">
            <Slot name="home.footer" props={{ games: list.data }} />
          </footer>
        )}
      </main>
    </Page>
  );
}

/** Every category with its tags, then collections and styles. */
function GroupsPage() {
  const games = useGames();
  return (
    <Page narrow title="All categories" back={backFromHere()}>
      <main className="column home topic">
        <header className="topic-head">
          <h2>All categories</h2>
        </header>
        <Load of={games} loading={<Skeleton />}>
          {({ data }) => {
            const list = groups(data);
            const { collections, styles } = extras(data);
            if (!list.length)
              return (
                <Notice
                  title="No categories yet"
                  action={<ButtonLink to="/">See all games</ButtonLink>}
                >
                  Check back soon.
                </Notice>
              );
            return (
              <>
                {list.map((g) => (
                  <section key={g.category} className="group">
                    <Link className="group-head" to={pagePath({ category: g.category })}>
                      <Face group={g} size={32} />
                      <h3>{CATEGORIES[g.category]}</h3>
                      <span>
                        {plural(g.count, 'game')}
                        <Icon name="next" size={14} />
                      </span>
                    </Link>
                    <ChipLinks
                      label={`${CATEGORIES[g.category]} tags`}
                      links={g.tags.map((tag) => linkTo({ tag }))}
                    />
                  </section>
                ))}
                {collections.length > 0 && (
                  <Section title="Collections">
                    <Rows>
                      {collections.map((c) => (
                        <Row
                          key={c.name}
                          to={browsePath({ collection: c.name })}
                          title={c.name}
                          detail={plural(c.count, 'game')}
                        />
                      ))}
                    </Rows>
                  </Section>
                )}
                {styles.length > 0 && (
                  <Section title="Styles">
                    <ChipLinks label="Styles" links={styles.map((tag) => linkTo({ tag }))} />
                  </Section>
                )}
              </>
            );
          }}
        </Load>
      </main>
    </Page>
  );
}

/** Games shown from the rest of a large category before it unfolds. */
const SOME_REST = 6;

function TopicGames({ all, page, b }: { all: GameSummary[]; page: Topic; b: Browse }) {
  const games = all.filter(isPublic);
  const f = useFavorites(all);
  const held = useHeld(f.games, `${f.who}:${f.ready}:${pagePath(page, b)}`);
  const [unfolded, setUnfolded] = useState(false);
  const [filtering, setFiltering] = useState(false);
  if (!f.ready) return <Skeleton />;
  const onFilter = () => setFiltering(true);
  const tabs = narrowing(games, page);
  const whole = !browsing({ ...b, category: undefined });
  const o = whole ? overview(games, page) : null;
  const rows = (list: GameSummary[]) => (
    <GameRows games={list} about status={status} actions={actions()} />
  );
  const cut = o && !unfolded && o.rest.length > SOME_REST + 2;
  return (
    <>
      {o && (
        <small className="topic-count">{plural(browse(games, page).games.length, 'game')}</small>
      )}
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
      {o ? (
        <>
          <Section
            title="Start here"
            aside={
              <FilterButton
                games={games}
                b={b}
                loved={held}
                page={page}
                n={0}
                onFilter={onFilter}
              />
            }
          >
            <Featured game={o.lead} />
          </Section>
          {o.shelves.map((x) => (
            <Section
              key={x.tag}
              title={TAGS[x.tag]}
              aside={<SeeAll to={pagePath(page, { tag: x.tag })} of={TAGS[x.tag]} />}
            >
              {rows(x.games)}
            </Section>
          ))}
          {o.rest.length > 0 && (
            <Section title="More games">
              {rows(cut ? o.rest.slice(0, SOME_REST) : o.rest)}
              {cut && (
                <More onClick={() => setUnfolded(true)}>Show {o.rest.length - SOME_REST} more</More>
              )}
            </Section>
          )}
        </>
      ) : (
        <Results games={games} b={b} loved={held} page={page} onFilter={onFilter} />
      )}
      {filtering && (
        <Filters games={games} b={b} loved={held} page={page} onClose={() => setFiltering(false)} />
      )}
    </>
  );
}

/** The page of one category or tag. */
function TopicPage({ params }: { params: Params }) {
  const games = useGames();
  const query = useSearch();
  const [sharing, setSharing] = useState(false);
  const page = topicOf(params.topic);
  if (!page) return <Missing />;
  const name = topicName(page);
  return (
    <Page
      narrow
      title={name}
      back={backFromHere()}
      actions={
        <BarButton
          icon="share"
          label="Share"
          aria-haspopup="dialog"
          onClick={() => setSharing(true)}
        />
      }
    >
      <main className="column home topic">
        <header className="topic-head">
          <h2>{name}</h2>
          <p>{topicAbout(page)}</p>
        </header>
        <Load of={games} loading={<Skeleton />}>
          {(list) => <TopicGames all={list.data} page={page} b={readPage(page, query)} />}
        </Load>
      </main>
      {sharing && (
        <Dialog title="Share" onClose={() => setSharing(false)}>
          <CopyField
            label="Link"
            value={location.origin + pagePath(page)}
            primary
            share={{ label: 'Share link', title: name, text: topicAbout(page) }}
          />
        </Dialog>
      )}
    </Page>
  );
}

export default defineFeature({
  routes: [
    { path: '/', component: Home },
    { path: GROUPS_PATH, component: GroupsPage },
    { path: '/browse/:topic', component: TopicPage },
  ],
  nav: [{ to: '/', label: 'Play', icon: 'home', order: -100 }],
});
