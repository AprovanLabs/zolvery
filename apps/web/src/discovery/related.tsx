// Ways from one game to others like it, for any screen that shows a game.
import { useMemo, useState } from 'react';
import {
  browsePath,
  byline,
  kinds,
  offers,
  pagePath,
  roots,
  sharedTag,
  similar,
  tagCounts,
} from 'zolvery/browse';
import {
  CATEGORIES,
  type GameSummary,
  isCategory,
  isLength,
  isPublic,
  LENGTHS,
  playersOf,
  playerTags,
  TAGS,
  type Tag,
} from 'zolvery/platform';
import { recentGames } from '../app/memory';
import { Link } from '../app/router';
import { ChipLinks, Section } from '../app/ui';
import { useFavorites } from '../favorites/use';
import { GameRows } from './rows';
import { useCatalog, useTaste } from './taste';
import './discovery.css';

const MOST = 3;

export interface TagLink {
  /** The page listing every game with this tag or category. */
  to: string;
  label: string;
}

export interface Alike {
  game: GameSummary;
  /** The tag it shares with the game asked about, when players are offered that tag. */
  tag?: Tag;
  /** A line for under its name, such as "Solitaire · Under 5 min". */
  detail: string;
}

export interface RelatedOptions {
  /** How many similar games. Three unless given. */
  most?: number;
  /** Puts games this player hasn't played lately first. */
  fresh?: boolean;
}

export interface Related {
  /** The game's tags, most important first, then its category. */
  links: TagLink[];
  /** Games like it, best first. */
  games: Alike[];
  /** The page listing more games like it, when there are more. */
  more?: string;
}

const NONE: Related = { links: [], games: [] };

/**
 * Where to go from `game`: its tags and games like it. Leaves out games the
 * player dismissed, favorited, or made. Empty while loading and for private games.
 */
export function useRelated(
  game: GameSummary,
  { most = MOST, fresh = false }: RelatedOptions = {},
): Related {
  const all = useCatalog();
  const taste = useTaste();
  const loved = useFavorites();
  const [recent] = useState(recentGames);
  const { games, counts } = useMemo(() => {
    const games = all.filter(isPublic);
    return { games, counts: tagCounts(games) };
  }, [all]);
  if (!games.length || !isPublic(game)) return NONE;

  const category = game.meta?.category;
  const links = [
    ...kinds(game)
      .filter((t) => offers(counts, t))
      .map((tag) => ({ to: pagePath({ tag }), label: TAGS[tag] })),
    ...(isCategory(category) ? [{ to: pagePath({ category }), label: CATEGORIES[category] }] : []),
  ];

  // Favorites are already close at hand.
  const skip = (g: GameSummary) => taste.skip(g) || loved.has(g.slug);
  const want = most + 1;
  const played = (g: GameSummary) => fresh && recent.includes(g.slug);
  const first = similar(game, games, (g) => skip(g) || played(g), want);
  const found =
    fresh && first.length < want
      ? [...first, ...similar(game, games, (g) => skip(g) || !played(g), want - first.length)]
      : first;

  const alike = (g: GameSummary): Alike => {
    const t = sharedTag(game, g, counts);
    if (!t || !offers(counts, t)) return { game: g, detail: byline(g) };
    const length = g.meta?.length;
    const who = playersOf(g.manifest);
    const count = playerTags(who).includes(t) ? who.count : who.label;
    const fact = who.multiplayer || !isLength(length) ? count : LENGTHS[length];
    return { game: g, tag: t, detail: `${TAGS[t]} · ${fact}` };
  };
  return {
    links,
    games: found.slice(0, most).map(alike),
    ...(found.length > most ? { more: browsePath({ like: game.slug }) } : {}),
  };
}

/** A game's tags and category as links. Draws nothing when it has none to offer. */
export function TagLinks({ game }: { game: GameSummary }) {
  return (
    <ChipLinks replay="show" label="More like this" links={useRelated(game, { most: 0 }).links} />
  );
}

/** One fresh game to try after a match, and the tags that lead to more. */
export function NextGame({ game }: { game: GameSummary }) {
  const { games, links } = useRelated(game, { most: 1, fresh: true });
  const [pick] = games;
  const tags = <ChipLinks quiet label="More like this" lead="Browse" links={links.slice(0, 3)} />;
  if (!pick) return tags;
  return (
    <Section title="Try next">
      <GameRows games={[pick.game]} detail={() => pick.detail} />
      {tags}
    </Section>
  );
}

/** The Remixes and Similar games sections for `game`. */
export function SimilarGames({ game, size }: { game: GameSummary; size?: number }) {
  const all = useCatalog();
  const { games, more } = useRelated(game);
  if (!isPublic(game)) return null;
  const shown = all.filter(isPublic);
  const family = roots(shown);
  const remixes = shown.filter((g) => family.get(g.slug) === game.slug);
  const details = new Map(games.map((a) => [a.game.slug, a.detail]));
  return (
    <>
      {remixes.length > 0 && (
        <Section
          title="Remixes"
          aside={
            remixes.length > MOST && (
              <Link className="text-link" to={browsePath({ remixes: game.slug })}>
                All {remixes.length} remixes
              </Link>
            )
          }
        >
          <GameRows games={remixes.slice(0, MOST)} size={size} />
        </Section>
      )}
      {games.length > 0 && (
        <Section
          title="Similar games"
          aside={
            more && (
              <Link className="text-link" to={more} aria-label="See all similar games">
                See all
              </Link>
            )
          }
        >
          <GameRows
            games={games.map((a) => a.game)}
            size={size}
            detail={(g) => details.get(g.slug)}
          />
        </Section>
      )}
    </>
  );
}
