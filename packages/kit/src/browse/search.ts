// Finds games, categories, and tags from what a player types.
import {
  CATEGORIES,
  CATEGORY_INFO,
  type Category,
  fitsPlayers,
  type GameSummary,
  isCategory,
  isTag,
  playersOf,
  playerTags,
  TAG_IDS,
  TAGS,
  type Tag,
  tagInfo,
} from 'zolvery/platform';
import { facts, fold, offers, tagCounts } from './likeness';
import { byPlace, byRating, standing, trendingCategories, trendingTags } from './standing';

/** Lowercase words without accents, apostrophes, or hyphens, for matching what people type. */
export const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’]/g, '')
    .replace(/[-_]/g, ' ');
const wordsOf = (s: string) => plain(s).split(/\s+/).filter(Boolean);

/** Words that say nothing about which game is wanted. */
const FILLER = new Set(['game', 'games', 'for', 'with', 'to', 'play', 'the', 'a', 'an', 'of']);
const meaningful = (words: string[]) => {
  const kept = words.filter((w) => !FILLER.has(w));
  return kept.length ? kept : words;
};

/** One form for singular and plural. */
function stem(w: string): string {
  if (w.length < 4) return w;
  if (/[^aeiou]ies$/.test(w)) return `${w.slice(0, -3)}i`;
  if (/[^aeiou]y$/.test(w)) return `${w.slice(0, -1)}i`;
  if (/(ch|sh|x|ss)es$/.test(w)) return w.slice(0, -2);
  return /[^su]s$/.test(w) ? w.slice(0, -1) : w;
}
const key = (words: string[]) => meaningful(words).map(stem).join(' ');

/** Whether two words differ by at most `most` edits, counting a swap as one. */
function near(a: string, b: string, most: number): boolean {
  if (Math.abs(a.length - b.length) > most) return false;
  let before: number[] = [];
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      let n = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        n = Math.min(n, before[j - 2] + 1);
      next.push(n);
    }
    if (Math.min(...next) > most) return false;
    [before, row] = [row, next];
  }
  return row[b.length] <= most;
}
/** Short words and numbers are taken as typed. */
const slack = (w: string) => (/\d/.test(w) || w.length < 4 ? 0 : w.length < 8 ? 1 : 2);
const close = (typed: string, word: string) => {
  const most = slack(typed);
  return most > 0 && near(typed, word, most);
};

// ---- Categories and tags

export type Topic = { category: Category; tag?: undefined } | { tag: Tag; category?: undefined };

interface Named {
  topic: Topic;
  name: string;
  /** The name first, then other words for it, each in its comparable form. */
  keys: string[];
}

const named = (topic: Topic, name: string, also: readonly string[] = []): Named => ({
  topic,
  name,
  keys: [name, ...also].map((s) => key(wordsOf(s))),
});
const TOPICS: Named[] = [
  ...(Object.keys(CATEGORIES) as Category[]).map((category) =>
    named({ category }, CATEGORIES[category], CATEGORY_INFO[category].also),
  ),
  ...TAG_IDS.map((tag) => named({ tag }, TAGS[tag], tagInfo(tag).also)),
];

const PHRASES = new Set(
  [
    ...Object.values(CATEGORY_INFO).flatMap((c) => c.also),
    ...TAG_IDS.flatMap((t) => [TAGS[t], ...(tagInfo(t).also ?? [])]),
  ].map(plain),
);

const within = (g: GameSummary, t: Topic) =>
  t.category ? g.meta?.category === t.category : !!g.meta?.tags?.includes(t.tag);

export const topicName = (t: Topic) => (t.category ? CATEGORIES[t.category] : TAGS[t.tag]);
export const topicAbout = (t: Topic) =>
  t.category ? CATEGORY_INFO[t.category].about : tagInfo(t.tag).about;

/** Categories and tags that match a search, best first, with how many games each holds. */
export function topics(
  games: readonly GameSummary[],
  query: string,
  most = 2,
): { topic: Topic; name: string; count: number }[] {
  const words = wordsOf(query);
  if (!words.length || words.every((w) => FILLER.has(w))) return [];
  const k = key(words);
  if (k.length < 3 || ASKS.some(([phrase]) => phrase === words.join(' '))) return [];
  const counts = tagCounts(games);
  const list = fold(games).kept;
  const score = ({ keys }: Named) => {
    if (keys[0] === k) return 5;
    if (keys.includes(k)) return 4;
    if (keys[0].startsWith(k) || (k.length > 3 && keys[0].includes(` ${k}`))) return 3;
    if (k.length > 3 && keys.some((x) => x.startsWith(k))) return 2;
    return keys.some((x) => close(k, x)) ? 1 : 0;
  };
  let hot: Set<string> | undefined;
  const rising = (t: Topic) => {
    hot ??= new Set<string>([...trendingCategories(list), ...trendingTags(list)]);
    return hot.has((t.category ?? t.tag)!) ? 1 : 0;
  };
  const found = TOPICS.flatMap((n) => {
    if (n.topic.tag && !offers(counts, n.topic.tag)) return [];
    const s = score(n);
    if (!s) return [];
    const count = list.filter((g) => within(g, n.topic)).length;
    return count ? [{ topic: n.topic, name: n.name, count, s, hot: rising(n.topic) }] : [];
  }).sort((a, b) => b.s - a.s || b.hot - a.hot || b.count - a.count);
  // Guesses at a typo only when nothing matches as typed.
  return found
    .filter((f) => f.s > 1 || found[0].s === 1)
    .slice(0, most)
    .map(({ topic, name, count }) => ({ topic, name, count }));
}

// ---- Ways to play

const NUMBERS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const PEOPLE = /^(players?|people|persons?)$/;

interface Ask {
  /** The words as typed. */
  text: string;
  fits: (g: GameSummary) => boolean;
  /** True when the words must be met, as with "4 players". */
  strict?: boolean;
}

const ASKS: [string, (g: GameSummary) => boolean][] = [
  ['daily', (g) => facts(g).daily],
  ['dailies', (g) => facts(g).daily],
  ['quick', (g) => g.meta?.length === 'quick'],
  ['short', (g) => g.meta?.length === 'quick'],
  ['long', (g) => g.meta?.length === 'long'],
  ['solo', (g) => facts(g).solo],
  ['singleplayer', (g) => facts(g).solo],
  ['single player', (g) => facts(g).solo],
  ['multiplayer', (g) => facts(g).multiplayer],
  ['offline', (g) => facts(g).offline],
  ['realtime', (g) => facts(g).realtime],
  ['real time', (g) => facts(g).realtime],
  ['pass and play', (g) => facts(g).shared],
];

const count = (w: string) =>
  /^\d{1,2}\+?$/.test(w) ? Number.parseInt(w, 10) : NUMBERS.indexOf(w) + 1;

/** Splits a search into the ways to play it asks for and the words left. */
function parse(words: string[]): { asks: Ask[]; rest: string[] } {
  const asks: Ask[] = [];
  const rest: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const joined = /^(\d{1,2})p$/.exec(words[i]);
    const n = joined ? Number(joined[1]) : PEOPLE.test(words[i + 1] ?? '') ? count(words[i]) : 0;
    if (n > 0) {
      const text = joined ? words[i] : `${words[i]} ${words[++i]}`;
      asks.push({
        text,
        strict: true,
        fits: (g) => fitsPlayers(playersOf(g.manifest), n),
      });
      continue;
    }
    const hit = ASKS.find(([phrase]) => {
      const parts = phrase.split(' ');
      return parts.every((p, j) => words[i + j] === p);
    });
    if (hit) {
      asks.push({ text: hit[0], fits: hit[1] });
      i += hit[0].split(' ').length - 1;
    } else rest.push(words[i]);
  }
  return { asks, rest };
}

// ---- Games

interface Entry {
  name: string;
  aliases: string[];
  kind: string;
  known: string;
  all: string;
  /** Words a typo may have meant. */
  vocabulary: string[];
}

function about(g: GameSummary) {
  const m = g.meta ?? {};
  const tags = new Set([...(m.tags ?? []), ...playerTags(playersOf(g.manifest))]);
  return [
    isCategory(m.category)
      ? `${CATEGORIES[m.category]} ${CATEGORY_INFO[m.category].also.join(' ')}`
      : '',
    ...[...tags].filter(isTag).map((t) => `${TAGS[t]} ${(tagInfo(t).also ?? []).join(' ')}`),
    ...(g.collections ?? []),
  ].join(' ');
}

const entries = new WeakMap<GameSummary, Entry>();
function entry(g: GameSummary): Entry {
  let e = entries.get(g);
  if (!e) {
    const name = plain(g.manifest.name);
    const aliases = (g.meta?.aliases ?? []).map(plain);
    const kind = plain(about(g));
    const known = `${name} ${aliases.join(' ')} ${kind}`;
    e = {
      name,
      aliases,
      kind,
      known,
      all: `${known} ${plain(`${g.manifest.description ?? ''} ${g.author}`)}`,
      vocabulary: [...new Set(known.split(/[^\p{L}\p{N}]+/u).filter(Boolean))],
    };
    entries.set(g, e);
  }
  return e;
}

type Match = (text: string, word: string) => boolean;
const literal: Match = (text, w) =>
  text.includes(w) || (w.length > 4 && w.endsWith('s') && text.includes(stem(w)));

function tierOf(words: string[], asks: Ask[], whole: string, match: Match = literal) {
  const every = (text: string) => words.every((w) => match(text, w));
  return (g: GameSummary) => {
    const { name, aliases, kind, known, all } = entry(g);
    if (name === whole) return 7;
    if (aliases.includes(whole)) return 6;
    if (!every(match === literal ? all : known)) return 0;
    const met = asks.every((a) => a.fits(g) || (!a.strict && all.includes(a.text)));
    if (!met) return 0;
    if (!words.length) return asks.every((a) => a.fits(g)) ? 3 : 1;
    if (every(name)) return 5;
    if (aliases.some(every)) return 4;
    return every(`${name} ${kind}`) ? 3 : 1;
  };
}

function rank(
  games: GameSummary[],
  words: string[],
  asks: Ask[],
  whole: string,
  match: Match = literal,
) {
  const score = tierOf(words, asks, whole, match);
  return games
    .map((g) => {
      const n = score(g);
      // Standing orders equals and never outweighs a better match.
      return [n > 0 ? n + standing(g) / 10 : 0, g] as const;
    })
    .filter(([n]) => n > 0)
    .sort((a, b) => b[0] - a[0])
    .map(([, g]) => g);
}

/** The most words a search may have for typos in it to be guessed at. */
const GUESSED = 6;

/** Words that ask for an order. With too little play to go on, the usual order stands. */
const LEANS: [string, (games: GameSummary[]) => GameSummary[]][] = [
  ['trending', (g) => byPlace(g, 'trending')],
  ['popular', (g) => g],
  ['most popular', (g) => g],
  ['top rated', (g) => byRating(g)],
  ['best rated', (g) => byRating(g)],
  ['highest rated', (g) => byRating(g)],
  ['highly rated', (g) => byRating(g)],
  ['most liked', (g) => byRating(g)],
  ['best', (g) => byRating(g)],
];
LEANS.sort((a, b) => b[0].length - a[0].length);

function lean(games: GameSummary[], typed: string[]) {
  const whole = typed.join(' ');
  for (const [phrase, order] of LEANS) {
    const parts = phrase.split(' ');
    const i = typed.findIndex((_, at) => parts.every((p, j) => typed[at + j] === p));
    if (i < 0) continue;
    // A game called that keeps its name.
    const named = games.some((g) => {
      const { name, aliases } = entry(g);
      return name.includes(whole) || aliases.some((a) => a.includes(whole));
    });
    if (named) return null;
    const rest = [...typed.slice(0, i), ...typed.slice(i + parts.length)];
    return { phrase, order, rest: rest.every((w) => FILLER.has(w)) ? [] : rest };
  }
  return null;
}

/** Games matching a search, best first. */
export function search(games: GameSummary[], query: string): GameSummary[] {
  const typed = wordsOf(query);
  const l = lean(games, typed);
  if (!l) return find(games, typed);
  if (!l.rest.length) return l.order(games);
  const found = find(games, l.rest);
  if (!found.length) return find(games, typed);
  // Keep closer matches ahead, ordering only within each kind of match.
  const { asks, rest } = parse(l.rest);
  const words = asks.length ? rest.filter((w) => !FILLER.has(w)) : meaningful(rest);
  const tier = tierOf(words, asks, l.rest.join(' '));
  return l.order(found).sort((a, b) => tier(b) - tier(a));
}

function find(games: GameSummary[], typed: string[]): GameSummary[] {
  const whole = typed.join(' ');
  if (!typed.length) return games;
  const { asks, rest } = parse(typed);
  const words = asks.length ? rest.filter((w) => !FILLER.has(w)) : meaningful(rest);

  let found: GameSummary[] = [];
  // "In a row" and "how many" mean more with their small words kept.
  if (words.length < typed.length && !asks.length && typed.length > 1) {
    const phrase = typed.filter((w) => w !== 'game' && w !== 'games').join(' ');
    found = rank(games, [phrase], [], whole);
    if (found.length && !PHRASES.has(phrase)) {
      const first = new Set(found);
      found = [...found, ...rank(games, words, asks, whole).filter((g) => !first.has(g))];
    }
  }
  if (!found.length) found = rank(games, words, asks, whole);
  if (found.length) return found;

  // Nothing matched as typed, so allow for a typo in names, categories, and tags.
  if (words.length > GUESSED) return found;
  const guess = (meant: (typed: string, word: string) => boolean) => {
    const fuzzy = new Map<string, Set<string>>();
    const vocabulary = new Set(games.flatMap((g) => entry(g).vocabulary));
    for (const w of new Set(words)) {
      const near = new Set<string>();
      for (const v of vocabulary) if (meant(w, v)) near.add(v);
      fuzzy.set(w, near);
    }
    const loose: Match = (text, w) =>
      literal(text, w) ||
      (fuzzy.get(w)!.size > 0 && text.split(/[^\p{L}\p{N}]+/u).some((v) => fuzzy.get(w)!.has(v)));
    return rank(games, words, asks, whole, loose);
  };
  found = guess(close);
  if (found.length) return found;
  // "sudko" for "sudoku": two slips in a word that starts right.
  return guess(
    (w, v) => close(w, v) || (slack(w) > 0 && w.length > 4 && w[0] === v[0] && near(w, v, 2)),
  );
}

const split = (s: string) =>
  plain(s)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/**
 * A search rewritten in the catalog's own words, or null when the catalog has
 * no word for one of them or finds nothing. What comes back is a game's name,
 * a category, a tag, or single words from first-party games, so words said
 * aloud never pass through as they were.
 */
export function catalogWords(games: GameSummary[], said: string): string | null {
  const words = split(said);
  if (!words.length || words.length > GUESSED) return null;
  const whole = words.join(' ');
  const own = games.filter((g) => !g.ownerId);
  for (const g of own) {
    const e = entry(g);
    if (split(e.name).join(' ') === whole) return g.manifest.name;
    const alias = g.meta?.aliases?.find((a) => split(a).join(' ') === whole);
    if (alias) return alias;
  }
  const k = key(words);
  const topic = TOPICS.find((n) => n.keys.includes(k));
  if (topic && search(games, topic.name).length) return topic.name;

  const l = lean(games, words);
  const { asks, rest } = parse(l ? l.rest : words);
  const vocabulary = new Map<string, string>();
  const learn = (w: string) => {
    if (!vocabulary.has(stem(w))) vocabulary.set(stem(w), w);
    vocabulary.set(w, w);
  };
  for (const n of TOPICS) for (const w of split(n.name)) learn(w);
  for (const g of own) for (const w of entry(g).vocabulary) learn(w);
  for (const g of own) for (const w of split(g.manifest.description ?? '')) learn(w);
  const out: string[] = l ? [l.phrase] : [];
  for (const a of asks) {
    const [n] = a.text.split(' ');
    out.push(a.strict ? `${count(n)} players` : a.text);
  }
  for (const w of rest) {
    if (FILLER.has(w)) continue;
    const known =
      vocabulary.get(w) ??
      vocabulary.get(stem(w)) ??
      (w.length > 4 ? [...vocabulary.values()].find((v) => v[0] === w[0] && close(w, v)) : null);
    if (!known) return null;
    if (!out.includes(known)) out.push(known);
  }
  const q = out.join(' ');
  return q && search(games, q).length ? q : null;
}
