// The website's search and filters, answered for native apps.
import {
  anyFilter,
  type Browse,
  beside,
  browse,
  browsePath,
  browsing,
  FEW_TAGS,
  type FilterGroup,
  filterCount,
  filterGroups,
  GROUPS_PATH,
  kept,
  MANY,
  narrowed,
  narrowing,
  nothingFound,
  offeredTags,
  plural,
  type Quick,
  quick,
  readBrowse,
  readPage,
  type Switch,
  scopeOf,
  showLabel,
  suggestions,
  type Topic,
  topicAbout,
  topicName,
  topicOf,
  unfiltered,
} from 'zolvery/browse';
import {
  APP_BROWSE_PATH,
  type AppBrowse,
  type AppChoice,
  type AppFinder,
  type GameSummary,
} from 'zolvery/platform';
import { BUDGET } from '../core/config';

/** Games in a native app need a connection. */
const WITHOUT: Switch[] = ['offline'];

const encode = (b: Browse) => browsePath({ ...b, q: undefined }).slice(2);

/** Where the website keeps its pages for one category or tag. */
const LINKS = `${GROUPS_PATH}/`;

/** What a page such as `/browse/solitaire?length=quick` lists. */
function linked(page: string): Browse {
  if (!page.startsWith(LINKS)) return {};
  const [id, rest = ''] = page.slice(LINKS.length).split('?');
  const topic = topicOf(id.replace(/\/$/, ''));
  return topic ? readPage(topic, rest) : {};
}

function read(query: URLSearchParams, account: boolean): Browse {
  const { all: _a, remixes: _r, ...b } = readBrowse(query.toString());
  const page = query.get('page');
  if (page) Object.assign(b, linked(page));
  // Left over from before signing out.
  if (!account) delete b.favorites;
  for (const s of WITHOUT) delete b[s];
  for (const k of ['collection', 'like'] as const) if ((b[k]?.length ?? 0) > 80) delete b[k];
  if (b.q !== undefined) {
    b.q = b.q.trim();
    if (!b.q) delete b.q;
  }
  // The usual order, left over from a search, would hold the list open with nothing to remove.
  if (b.sort === 'popular' && !b.q && !b.favorites && !b.like && !b.rated) delete b.sort;
  return b;
}

const choice = (id: string, label: string, to: Browse, on = false): AppChoice => ({
  id,
  label,
  ...(on ? { on: true as const } : {}),
  to: encode(to),
});
const fresh = (id: string, label: string, to: Browse): AppChoice => ({
  ...choice(id, label, to),
  fresh: true,
});

/** The category or tag a list is about, as the website's page for it would be. */
function topicIn(b: Browse): Topic | undefined {
  if (b.q || b.like || b.collection || b.favorites) return undefined;
  if (b.category) return { category: b.category };
  return b.tag ? { tag: b.tag } : undefined;
}

function answer(games: GameSummary[], b: Browse, loved: readonly string[]): AppBrowse {
  const long = games.length > MANY;
  const found = browse(games, b, loved).games;
  const tabs = quick(games, b, loved);
  const topic = long ? topicIn(b) : undefined;
  const narrow = topic ? narrowing(games, topic) : [];
  const chips = beside(b, [...tabs, ...narrow]);
  const scope = scopeOf(games, b, tabs);
  // The app has no back button here, so a list about one thing offers its own way out.
  if (b.like) {
    const like = games.find((g) => g.slug === b.like);
    chips.push({
      label: like ? `Like ${like.manifest.name}` : 'Similar games',
      without: { ...b, like: undefined },
    });
  }
  if (b.collection) chips.push({ label: b.collection, without: { ...b, collection: undefined } });
  // A short catalog has no row of categories.
  if (b.category && !tabs.length)
    chips.push({
      label: topicName({ category: b.category }),
      without: { ...b, category: undefined },
    });
  const limited = narrowed(b, chips) || !!scope;
  const { matching, ways } = suggestions(games, b, found.length, limited);

  // A choice from the second row belongs to its category, so another category starts over.
  const leave = narrow[0]?.to(b) ?? b;
  const tab = (t: Quick) => choice(t.id, t.label, t.to(t.is(b) ? b : leave), t.is(b));

  const idle = !browsing(b);
  const ideas: AppChoice[] =
    idle && long
      ? offeredTags(games)
          .slice(0, FEW_TAGS)
          .map((tag) => fresh(tag, topicName({ tag }), { tag }))
      : matching.map(({ topic: t, name, count }) => ({
          ...fresh(t.category ?? t.tag, name, t),
          count,
        }));

  const about = topic && encode(b) === encode(topic) ? topicAbout(topic) : undefined;

  const out: AppBrowse = {
    filters: encode(b),
    tabs: tabs.map(tab),
    narrow: narrow.map((t) => choice(t.id, t.label, t.to(b), t.is(b))),
    chosen: chips.map((c, i) => choice(`${i}`, c.label, c.without)),
    ideas,
    title: scope || plural(found.length, 'game'),
    ...(about ? { about } : {}),
    games: found.map((g) => g.slug),
  };

  if (!found.length) {
    const none = !!b.favorites && !kept(games, loved).length;
    out.empty = {
      title: none ? 'No favorites yet' : 'No games found',
      text: none ? 'Tap the heart beside a game to keep it here.' : nothingFound(b, limited),
      action: none
        ? fresh('clear', 'See all games', {})
        : limited
          ? choice('clear', 'Clear filters', {})
          : fresh('clear', 'Clear search', {}),
      ...(ways.length
        ? {
            ways: {
              title: 'Or browse a category',
              choices: ways.map(({ topic: t, name }) => fresh(t.category ?? t.tag, name, t)),
            },
          }
        : {}),
    };
  }

  if (long) {
    const groups = filterGroups(games, b, loved, {
      within: b.category ? { category: b.category } : undefined,
      without: WITHOUT,
      collections: true,
    });
    const cleared = { ...unfiltered(b), collection: undefined };
    const set = anyFilter(b) || !!b.collection;
    out.filter = {
      title: 'Filter games',
      count: filterCount(b, tabs) + (b.collection ? 1 : 0),
      groups: groups.map(({ options, ...g }: FilterGroup) => ({
        ...g,
        choices: options.map((o) =>
          choice(
            o.id,
            o.label,
            g.id === 'category' && b.category ? { ...leave, category: o.to.category } : o.to,
            o.on,
          ),
        ),
      })),
      ...(set ? { clear: choice('clear', 'Clear all', cleared) } : {}),
      done: showLabel(found.length),
    };
  }
  return out;
}

/** What browsing reads of a catalog, apart from its rules, which `version` names. */
const fingerprint = (games: readonly GameSummary[]) =>
  JSON.stringify(
    games.map((g) => [
      g.slug,
      g.version,
      g.author,
      g.meta,
      g.listedAt,
      g.featured,
      g.collections,
      g.also,
      g.liked,
      g.trending,
      g.topRated,
    ]),
  );

/**
 * Answers searches over the games an app offers. Holds one copy of them, so
 * that what search prepares for each game lasts, and a few recent answers.
 */
export function appBrowser() {
  let held = { key: '', games: [] as GameSummary[], answers: new Map<string, AppBrowse>() };
  const hold = (games: GameSummary[]) => {
    const key = fingerprint(games);
    if (key !== held.key) held = { key, games, answers: new Map() };
    return held;
  };
  /** `favorites` is null for someone without an account. */
  const ask = (games: GameSummary[], query: URLSearchParams, favorites: string[] | null = []) => {
    const { games: list, answers } = hold(games);
    const b = read(query, favorites !== null);
    const loved = kept(list, favorites ?? []).map((g) => g.slug);
    // What people type isn't held on to.
    if (b.q) return answer(list, b, loved);
    const key = `${browsePath(b)} ${loved.join(',')}`;
    let got = answers.get(key);
    if (got) answers.delete(key);
    else got = answer(list, b, loved);
    answers.set(key, got);
    if (answers.size > BUDGET.discovery.browseAnswers) answers.delete(answers.keys().next().value!);
    return got;
  };
  return {
    ask,
    finder: (games: GameSummary[]): AppFinder => ({
      path: APP_BROWSE_PATH,
      start: ask(games, new URLSearchParams()),
      links: [LINKS],
    }),
  };
}
