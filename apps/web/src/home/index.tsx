import {
  type CSSProperties,
  type ReactNode,
  type Ref,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  anyFilter,
  arrange,
  type Browse,
  beside,
  browse,
  browsePath,
  browsing,
  byline,
  extras,
  FEW_TAGS,
  filterCount,
  filterGroups,
  fold,
  folded,
  GROUPS_PATH,
  type Group,
  groups,
  narrowed as isNarrowed,
  kept,
  MANY,
  narrowing,
  nothingFound,
  offeredTags,
  overview,
  pagePath,
  quick,
  readBrowse,
  readPage,
  scopeOf,
  search,
  showLabel,
  suggestions,
  type Topic,
  topicAbout,
  topicName,
  topicOf,
  unfiltered,
} from 'zolvery/browse';
import {
  CATEGORIES,
  type GameSummary,
  hasAccount,
  isPublic,
  signInPath,
  TAGS,
} from 'zolvery/platform';
import { lockedWords, offlineLock } from '../../pwa/access';
import { apiOrStored, useLoad, useSession } from '../app/api';
import { defineFeature } from '../app/features';
import { plural } from '../app/format';
import { host } from '../app/host';
import { recentGames } from '../app/memory';
import { filled, Slot, sources } from '../app/registry';
import { useRenew, useRound } from '../app/renew';
import { goBack, Link, navigate, type Params, useSearch } from '../app/router';
import { SHELL } from '../app/shell';
import {
  BarButton,
  Button,
  ButtonLink,
  ChipLinks,
  Chips,
  ChoiceRow,
  CopyField,
  Dialog,
  dismiss,
  GameIcon,
  Icon,
  Load,
  Missing,
  More,
  Notice,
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
import { type GamePick, GameRows } from '../discovery/rows';
import { useTaste } from '../discovery/taste';
import { useFavorites } from '../favorites/use';
import { backFromHere, DayLeft } from '../play/layout';
import { playPath } from '../play/model';
import { Stale, searchAsked, searchOpened, useAskedSearch, useColumns } from './root';
import { Spotlight } from './spotlight';
import './home.css';

const status = (game: GameSummary) => <Slot name="home.game" props={{ game }} />;
// Asked while rendering, once every feature is known.
const actions = () =>
  filled('home.actions')
    ? (game: GameSummary) => <Slot name="home.actions" props={{ game }} />
    : undefined;

/** The catalog's column, as wide as its columns of games need. */
function Column({
  at,
  className,
  replay,
  children,
}: {
  at?: Ref<HTMLElement>;
  className?: string;
  replay?: 'show';
  children: ReactNode;
}) {
  const columns = useColumns();
  return (
    <main
      ref={at}
      data-replay={replay}
      className={`column home${className ? ` ${className}` : ''}`}
      data-columns={columns > 1 ? columns : undefined}
      style={columns > 1 ? ({ '--columns': columns } as CSSProperties) : undefined}
    >
      {children}
      {host.root && <Stale />}
    </main>
  );
}

/**
 * Favorites as they were when this view opened or was renewed, so that rows
 * stay put while the player changes them here.
 */
function useHeld(games: readonly string[], opened: string) {
  const view = `${useRound()}:${opened}`;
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
            <span className="featured-status" data-replay="hide">
              {status(game)}
            </span>
          </div>
          <p data-replay={!game.manifest.description && game.ownerId ? 'hide' : undefined}>
            {game.manifest.description || byline(game)}
          </p>
        </div>
        {actions()?.(game)}
      </div>
      <ButtonLink to={playPath(game.slug)}>Play</ButtonLink>
    </div>
  );
}

export function Skeleton() {
  return (
    <div className="skeleton" role="status" aria-busy="true" aria-label="Loading">
      <i />
      <i />
      <i />
      <i />
    </div>
  );
}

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
  /** Set where the list is for choosing a game. */
  choosing?: Choosing;
}

/** A list for choosing a game, whose search and filters stay on the page. */
interface Choosing {
  go: typeof go;
  pick: GamePick;
  /** Heads the list while nothing narrows it. Without it the heading is for screen readers. */
  title?: string;
}

function Filters({ games, b, loved, page, choosing, onClose }: View & { onClose: () => void }) {
  const taste = useTaste();
  const [unfolded, setUnfolded] = useState<string[]>([]);
  const n = browse(games, b, loved).games.length;
  const change = (next: Browse) => (choosing?.go ?? go)(next, page, true);
  const choose = (options: { id: string; to: Browse }[]) => (id: string) =>
    change(options.find((o) => o.id === id)!.to);
  const named = (options: { id: string; label: string }[]) =>
    options.map((o) => ({ value: o.id, label: o.label }));
  return (
    <Dialog title="Filter games" onClose={onClose} replay="show">
      <div className="filter-form">
        {filterGroups(games, b, loved, { page, without: host.root ? ['offline'] : [] }).map((g) => {
          if (g.kind === 'order')
            return (
              <ChoiceRow
                key={g.id}
                label={g.title}
                value={g.options.find((o) => o.on)?.id ?? ''}
                options={named(g.options)}
                onChange={choose(g.options)}
              />
            );
          if (g.kind === 'many')
            return (
              <div key={g.id}>
                {g.options.map((o) => (
                  <SwitchRow key={o.id} label={o.label} on={o.on} onChange={() => change(o.to)} />
                ))}
              </div>
            );
          const shown = unfolded.includes(g.id) ? g.options : folded(g);
          const chips = (
            <Chips
              key={g.id}
              label={g.title}
              title={g.title}
              options={named(shown)}
              on={(v) => shown.some((o) => o.id === v && o.on)}
              onToggle={choose(shown)}
            />
          );
          if (g.shown === undefined) return chips;
          return (
            <div key={g.id}>
              {chips}
              {shown.length < g.options.length && (
                <More onClick={() => setUnfolded([...unfolded, g.id])}>{g.more}</More>
              )}
            </div>
          );
        })}
        {!choosing && taste.dismissed.length > 0 && (
          <p className="hint">
            {plural(taste.dismissed.length, 'game')} left out of suggestions.{' '}
            <TextButton onClick={() => taste.restore()}>
              Suggest {taste.dismissed.length === 1 ? 'it' : 'them'} again
            </TextButton>
          </p>
        )}
        <div className="actions filter-end">
          {anyFilter(b, page) && (
            <Button kind="quiet" onClick={() => change(unfiltered(b, page))}>
              Clear all
            </Button>
          )}
          <Button kind="primary" onClick={onClose}>
            {showLabel(n)}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function FilterButton({
  games,
  b,
  loved,
  page,
  n,
  kind = 'quiet',
  onFilter,
  choosing,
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
        <Filters
          games={games}
          b={b}
          loved={loved}
          page={page}
          choosing={choosing}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

/** One row of quick choices below the search field. */
function Bar({ games, b, loved, choosing }: View) {
  const tabs = quick(games, b, loved);
  const on = tabs.find((t) => t.is(b));
  if (!tabs.length) return null;
  return (
    <div className="filters" data-replay="show">
      <Tabs
        label="Filter games"
        scroll
        tabs={tabs}
        value={on?.id ?? 'all'}
        onChange={(id) =>
          (choosing?.go ?? go)(tabs.find((t) => t.id === id)!.to(b), undefined, true)
        }
      />
    </div>
  );
}

function Results({
  games,
  b,
  loved,
  page,
  onFilter,
  choosing,
  clear,
}: View & { clear?: () => void }) {
  const { actor, signIn } = useSession();
  const f = useFavorites();
  const found = browse(games, b, loved);
  const tabs = page ? narrowing(games, page) : quick(games, b, loved);
  const chips = beside(b, tabs, page);
  const long = games.length > MANY;
  const change = (next: Browse) => (choosing?.go ?? go)(next, page, long);
  const scope = scopeOf(games, b, tabs);
  const count = plural(found.games.length, 'game');
  const narrowed = isNarrowed(b, chips, page);
  const limited = narrowed || !!scope;
  // Choosing leads to no other page.
  const { matching, ways } = choosing
    ? { matching: [], ways: [] }
    : suggestions(games, b, found.games.length, limited);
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
          choosing ? (
            <Button onClick={() => change({})}>Browse games</Button>
          ) : (
            <ButtonLink kind="secondary" to="/">
              Browse games
            </ButtonLink>
          )
        }
      >
        Tap the heart beside a game to keep it here.
      </Notice>
    );
  // Search results hint at what was typed, and favorites are the player's own.
  const replay = b.q?.trim() || b.favorites ? 'block' : 'show';
  return (
    <>
      {chips.length > 0 && (
        <div className="chips chosen" data-replay="show">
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
      <ChipLinks label="Matching groups" links={matching.map((g) => linkTo(g.topic, g.count))} />
      {found.games.length ? (
        <Section
          replay={replay}
          title={scope || (choosing && !limited && !b.q?.trim() && choosing.title) || count}
          implied={!!choosing && !choosing.title && !limited && !b.q?.trim()}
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
              : scope &&
                !choosing && (
                  <Link className="text-link" to={browsePath(long ? EVERY : {})}>
                    Back to all games
                  </Link>
                )
          }
        >
          <GameRows
            games={found.games}
            about={!!page || !!choosing}
            status={choosing ? undefined : status}
            actions={choosing ? undefined : actions()}
            detail={(g) => byline(g, found.count.get(g.slug))}
            pick={choosing?.pick}
          />
          {b.favorites && signIn && !hasAccount(actor) && !choosing && (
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
          replay="hide"
          title="No games found"
          action={
            limited ? (
              <Button onClick={() => change(page ? page : { q: b.q })}>Clear filters</Button>
            ) : (
              <Button onClick={clear}>Clear search</Button>
            )
          }
        >
          {nothingFound(b, limited)}
        </Notice>
      )}
      {ways.length > 0 && (
        <Section title="Or browse a category" replay="show">
          <ChipLinks label="Categories" links={ways.map((w) => linkTo(w.topic))} />
        </Section>
      )}
    </>
  );
}

const Face = ({ group, size }: { group: Group; size: number }) => (
  <GameIcon src={group.face.icon} name={CATEGORIES[group.category]} size={size} />
);

function Shelves({ games, loved }: Omit<View, 'b'>) {
  const { day } = useSession();
  const taste = useTaste();
  const [recent, setRecent] = useState(recentGames);
  useRenew(() => setRecent(recentGames()));
  const columns = useColumns();
  const [dropped, setDropped] = useState<GameSummary | null>(null);
  const { count } = fold(games);
  const s = arrange(games, day, recent, sources.length > 0, {
    skip: taste.skip,
    favorites: loved,
    columns,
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
          replay="block"
          title={s.favorites.title}
          aside={s.favorites.more && <SeeAll to={s.favorites.more} of={s.favorites.title} />}
        >
          {rows(s.favorites.games)}
        </Section>
      )}
      <Section
        replay="show"
        title={s.daily ? 'Today' : s.spots.length ? 'Start here' : 'Featured'}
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
      {s.again.length > 0 && (
        <Section title="Recently played" replay="block">
          {rows(s.again)}
        </Section>
      )}
      {(s.picks.length > 0 || dropped) && (
        <Section title="For you" replay="block">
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
          replay="show"
          title="Browse"
          aside={
            <Link className="text-link" to={GROUPS_PATH}>
              All categories
            </Link>
          }
        >
          <nav
            className="groups"
            aria-label="Categories"
            style={
              columns > 1
                ? ({ '--across': Math.min(s.groups.length, 8) } as CSSProperties)
                : undefined
            }
          >
            {s.groups.map((g) => (
              <Link key={g.category} to={pagePath({ category: g.category })}>
                <Face group={g} size={48} />
                <span>
                  <b>{CATEGORIES[g.category]}</b>
                  {g.trending ? (
                    <small className="rising">Trending</small>
                  ) : (
                    <small>{plural(g.count, 'game')}</small>
                  )}
                </span>
              </Link>
            ))}
          </nav>
        </Section>
      )}
      {s.spots.length > 0 && <Spotlight key={day} spots={s.spots} across={columns} />}
      {s.shelves.map((x) => (
        <Section
          key={x.title}
          replay="show"
          title={x.title}
          aside={x.more && <SeeAll to={x.more} of={x.title} />}
        >
          {rows(x.games)}
        </Section>
      ))}
      {s.total > 0 && (
        <div className="every" data-replay="show">
          <ButtonLink to={browsePath(EVERY)} kind="secondary">
            See all {s.total} games
          </ButtonLink>
        </div>
      )}
    </>
  );
}

function Catalog(
  props: Omit<Parameters<typeof Listing>[0], 'f'> & {
    field: ReactNode;
    /** Leaves search, where the field is always there. */
    cancel?: (() => void) | null;
  },
) {
  const { games: all, offline, b, field, cancel } = props;
  const f = useFavorites(all);
  const games = all.filter(isPublic);
  const long = !offline && games.length > MANY;
  const n = long ? filterCount(b, quick(games, b, f.games)) : 0;
  // The field keeps its place in the tree, so typing goes on while favorites load.
  return (
    <>
      {field && (
        <div className="finder">
          {field}
          {long && cancel !== null && (
            <FilterButton games={games} b={b} loved={f.games} n={n} kind="secondary" />
          )}
          {cancel && (
            <Button kind="quiet" className="finder-cancel" onClick={cancel}>
              Cancel
            </Button>
          )}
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
  const columns = useColumns();
  // Typing a search keeps the same view.
  const held = useHeld(
    f.games,
    `${f.who}:${f.ready}:${f.failed}:${browsePath({ ...b, q: undefined, all: undefined })}`,
  );
  if (offline) {
    const locked = offlineLock();
    if (locked) return <Notice title="You're offline">{lockedWords(locked)}</Notice>;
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
        replay="show"
        label="Popular tags"
        links={ideas.slice(0, FEW_TAGS * columns).map((tag) => linkTo({ tag }))}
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

/** How long the catalog counts as fresh on coming back to it. */
const FRESH_MS = 5 * 60_000;

export function useGames() {
  const { offline } = useSession();
  return useLoad(`/games:${!!offline}`, () => apiOrStored<GameSummary[]>('/games'), {
    keep: true,
    renew: FRESH_MS,
  });
}

function Footer({ games }: { games: GameSummary[] }) {
  return (
    <footer className="foot" data-replay="show">
      <Slot name="home.footer" props={{ games }} />
      {/* The apps leave out making games, and their store pages say what Zolvery is. */}
      {SHELL === 'web' && (
        <p className="home-about">
          Zolvery is a place to play and make small games. Sign in to keep your scores and join
          leaderboards.
        </p>
      )}
    </footer>
  );
}

/** The home page without its games, which load in the browser. */
const Outline = () => (
  <main>
    <h1>Zolvery</h1>
    <Footer games={[]} />
  </main>
);

function Home() {
  const games = useGames();
  const b = readBrowse(useSearch());
  // Short and offline catalogs keep the field's state here. Long ones keep it in the address.
  const [open, setOpen] = useState(!!b.q);
  const [focus, setFocus] = useState(false);
  const list = games.status === 'ready' ? games.data : null;
  const count = list?.data.filter(isPublic).length ?? 0;
  const long = !!list && !list.offline && count > MANY;
  const shown = long ? browsing(b) : open || !!b.q;
  if (focus && !shown) setFocus(false);
  // At the root of a native app the field is always there, and stays the same
  // one as search opens so that the keyboard comes up.
  const always = !!host.root;
  const main = useRef<HTMLElement>(null);
  const input = () => main.current?.querySelector<HTMLInputElement>('.finder input');
  // However search closes, the keyboard goes with it and the next tap reopens it.
  useLayoutEffect(() => {
    if (always && !shown) input()?.blur();
  }, [always, shown]);
  const close = () => {
    setOpen(false);
    setFocus(false);
    if (always) goBack();
    else if (long) navigate('/');
    else if (b.q) go({ ...b, q: undefined });
  };
  const begin = () => {
    if (shown) return;
    if (long) go(EVERY);
    else setOpen(true);
  };
  const searchable = !!list?.data.length;
  useAskedSearch(searchable, () => {
    dismiss();
    begin();
    input()?.focus();
  });
  useEffect(() => {
    if (!searchable || !searchAsked()) return;
    searchOpened();
    input()?.focus();
  }, [searchable]);
  const clear = () => (long ? go({ ...b, q: undefined }, undefined, true) : close());
  const field = always
    ? !!list?.data.length && (
        <SearchField
          label="Search games"
          placeholder={shown ? 'Search games' : `Search ${plural(count, 'game')}`}
          enterKeyHint="search"
          value={b.q ?? ''}
          onFocus={begin}
          onChange={(q) => {
            setOpen(true);
            go({ ...b, q: q || undefined }, undefined, long);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') long && b.q ? clear() : close();
          }}
        />
      )
    : shown && (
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
        !always &&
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
      <Column at={main}>
        <h1 className="sr-only">Zolvery games</h1>
        {!list && field && <div className="finder">{field}</div>}
        <Load of={games} loading={<Skeleton />}>
          {(list) => (
            <Catalog
              games={list.data}
              offline={list.offline}
              b={b}
              clear={clear}
              field={field}
              cancel={always ? (shown ? close : null) : undefined}
            />
          )}
        </Load>
        {list && !b.q?.trim() && <Footer games={list.data} />}
      </Column>
    </Page>
  );
}

/**
 * The catalog's list of `games` for choosing one. Search and filters stay on
 * this page. `children` comes above the list while nothing narrows it.
 */
export function Chooser({
  games,
  pick,
  title,
  children,
}: {
  games: GameSummary[];
  pick: GamePick;
  /** Heads the list while nothing narrows it. */
  title?: string;
  children?: ReactNode;
}) {
  const [b, setB] = useState<Browse>(EVERY);
  const f = useFavorites(games);
  const loved = f.games;
  const choosing: Choosing = { go: (next) => setB({ ...next, ...EVERY }), pick, title };
  const view = { games, b, loved, choosing };
  const long = games.length > MANY;
  const tabs = quick(games, b, loved);
  const whole = !b.q?.trim() && !isNarrowed(b, beside(b, tabs));
  return (
    <>
      {long && (
        <>
          <div className="finder">
            <SearchField
              label="Search games"
              enterKeyHint="search"
              value={b.q ?? ''}
              onChange={(q) => choosing.go({ ...b, q: q || undefined })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
                if (e.key === 'Escape') choosing.go({ ...b, q: undefined });
              }}
            />
            <FilterButton {...view} n={filterCount(b, tabs)} kind="secondary" />
          </div>
          <Bar {...view} />
        </>
      )}
      {whole && children}
      {games.length > 0 && <Results {...view} clear={() => choosing.go({ ...b, q: undefined })} />}
    </>
  );
}

/** Categories one under another, or side by side where there is room. */
function GroupList({ children }: { children: ReactNode }) {
  return useColumns() > 1 ? <div className="group-list">{children}</div> : children;
}

/** Every category with its tags, then collections and styles. */
function GroupsPage() {
  const games = useGames();
  useAskedSearch(games.status === 'ready');
  return (
    <Page narrow title="All categories" back={backFromHere()} replay="show">
      <Column className="topic" replay="show">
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
                <GroupList>
                  {list.map((g) => (
                    <section key={g.category} className="group">
                      <Link className="group-head" to={pagePath({ category: g.category })}>
                        <Face group={g} size={32} />
                        <h3>{CATEGORIES[g.category]}</h3>
                        <span>
                          {g.trending && <em className="rising">Trending ·</em>}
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
                </GroupList>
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
      </Column>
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
  const columns = useColumns();
  if (!f.ready) return <Skeleton />;
  const some = columns > 1 ? columns * 4 : SOME_REST;
  const onFilter = () => setFiltering(true);
  const tabs = narrowing(games, page);
  const whole = !browsing({ ...b, category: undefined });
  const o = whole ? overview(games, page, columns) : null;
  const rows = (list: GameSummary[]) => (
    <GameRows games={list} about status={status} actions={actions()} />
  );
  const cut = o && !unfolded && o.rest.length > some + 2;
  return (
    <>
      {o && (
        <small className="topic-count" data-replay="show">
          {plural(browse(games, page).games.length, 'game')}
        </small>
      )}
      {tabs.length > 0 && (
        <div className="topic-tabs" data-replay="show">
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
            replay="show"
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
          {o.trending.length > 0 && (
            <Section
              title="Trending"
              replay="show"
              aside={<SeeAll to={pagePath(page, { sort: 'trending' })} of="Trending" />}
            >
              {rows(o.trending)}
            </Section>
          )}
          {o.shelves.map((x) => (
            <Section
              key={x.tag}
              replay="show"
              title={TAGS[x.tag]}
              aside={<SeeAll to={pagePath(page, { tag: x.tag })} of={TAGS[x.tag]} />}
            >
              {rows(x.games)}
            </Section>
          ))}
          {o.rest.length > 0 && (
            <Section title="More games" replay="show">
              {rows(cut ? o.rest.slice(0, some) : o.rest)}
              {cut && (
                <More onClick={() => setUnfolded(true)}>Show {o.rest.length - some} more</More>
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
  useAskedSearch(games.status === 'ready');
  if (!page) return <Missing />;
  const name = topicName(page);
  const link = location.origin + pagePath(page);
  const share = async () => {
    // A native app's own sheet needs no dialog before it.
    if (host.root) {
      const how = await host.share({ url: link, title: name, text: topicAbout(page) });
      if (how !== 'failed') return;
    }
    setSharing(true);
  };
  return (
    <Page
      narrow
      replay="show"
      title={name}
      back={backFromHere()}
      actions={
        <BarButton
          icon="share"
          label="Share"
          aria-haspopup={host.root ? undefined : 'dialog'}
          onClick={share}
        />
      }
    >
      <Column className="topic">
        <header className="topic-head" data-replay="show">
          <h2>{name}</h2>
          <p>{topicAbout(page)}</p>
        </header>
        <Load of={games} loading={<Skeleton />}>
          {(list) => <TopicGames all={list.data} page={page} b={readPage(page, query)} />}
        </Load>
      </Column>
      {sharing && (
        <Dialog title="Share" onClose={() => setSharing(false)}>
          <CopyField
            label="Link"
            value={link}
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
    { path: '/', component: Home, prerender: Outline },
    { path: GROUPS_PATH, component: GroupsPage },
    { path: '/browse/:topic', component: TopicPage },
  ],
  nav: [{ to: '/', label: 'Play', icon: 'home', order: -100 }],
});
