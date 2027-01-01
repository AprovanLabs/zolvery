// The series of single-game videos. Results get compared across games, so every video
// shares one length, one ending, and the structure its genre sets. Specs supply only
// the footage and the words about the game.
import { existsSync, readdirSync } from 'node:fs';
import { REPO, json } from './env.mjs';
import { COUNT, WHERE } from './brand.mjs';

/** Games left out of marketing: unpromoted ones, then those the mobile apps don't carry. */
export const SKIP = ['mafia', 'reversi', 'blackjack', 'lettered', 'hop',
  'doodles-astray', 'dusty-placard', 'evenly-torn', 'fib-almanac', 'poetry-slam', 'riddlewright', 'stolen-rhymes', 'twine-and-tacks', 'twins-out'];
/** Games waiting on a rework. `group:` targets leave them out. */
export const LATER = ['bowling', 'clatterhoop', 'cornhole', 'least-pleased'];

/** Seconds of play before the end card. */
export const BODY = 12;

/** How each format divides BODY. `think` is the countdown that opens each play-along round. */
export const FORMATS = {
  walkthrough: { parts: 3, think: 0 },
  highlights: { parts: 3, think: 0 },
  playalong: { parts: 2, think: 3 },
};

/** Longest text allowed, in characters. */
export const LIMITS = { hook: 46, cap: 40, say: 34, caption: 120 };

/** The end card under the game's name. */
export const ENDING = { head: 'Free. No ads.', sub: `${COUNT} games ${WHERE}` };

const GENRES = {
  board: { group: 'board', format: 'walkthrough', tag: '#boardgames', music: ['caravan', 'bazaar', 'harbor', 'waltz', 'orchard', 'parlor', 'clockwork', 'heist'] },
  logic: { group: 'puzzles', format: 'playalong', tag: '#puzzlegame', music: ['tiptoe', 'clockwork', 'lantern', 'sundial', 'study', 'lullaby', 'porch', 'orchard'] },
  cards: { group: 'cards', format: 'highlights', tag: '#cardgames', music: ['cardTable', 'heist', 'parlor', 'postcard', 'picnic', 'lantern', 'barn'] },
  dice: { group: 'cards', format: 'highlights', tag: '#dicegame', music: ['heist', 'cardTable', 'barn'] },
  word: { group: 'words', format: 'walkthrough', tag: '#wordgames', music: ['marbles', 'picnic', 'sundial', 'porch', 'parlor', 'postcard'] },
  trivia: { group: 'words', format: 'playalong', tag: '#trivia', music: ['postcard', 'harbor', 'cardTable', 'regatta'] },
  sports: { group: 'sports-party', format: 'highlights', tag: '#sportsgames', music: ['gameDay', 'sprint', 'regatta', 'barn', 'bazaar'] },
  party: { group: 'sports-party', format: 'walkthrough', tag: '#partygames', music: ['marbles', 'regatta', 'picnic', 'heist', 'tiptoe', 'barn'] },
};
export const GROUPS = [...new Set(Object.values(GENRES).map((g) => g.group))];

let all;
/** Every game in the checkout with its category, read from games/<slug>/listing.json. */
function listings() {
  all ??= readdirSync(`${REPO}/games`).filter((s) => existsSync(`${REPO}/games/${s}/game.tsx`)).sort().map((slug) => {
    const f = `${REPO}/games/${slug}/listing.json`;
    return { slug, category: existsSync(f) ? json(f).category : 'board' };
  });
  return all;
}
const genre = (category) => GENRES[category] ?? GENRES.board;

/** The games of a group, or of a category, that belong in the series. */
export const members = (key, value) => listings().filter((g) => !SKIP.includes(g.slug) && !LATER.includes(g.slug) && (key === 'group' ? genre(g.category).group : g.category) === value).map((g) => g.slug);

/** What the series fixes for one game. */
export function series(slug, name) {
  const category = listings().find((g) => g.slug === slug)?.category ?? 'board';
  const G = genre(category);
  // Neighbors in a category take turns through its music.
  const k = Math.max(0, listings().filter((g) => g.category === category && !SKIP.includes(g.slug)).findIndex((g) => g.slug === slug));
  return {
    category, group: G.group, format: G.format, ...FORMATS[G.format],
    music: { style: G.music[k % G.music.length], seconds: BODY },
    post: (text) => `${text.trim()} Play ${name} free at zolvery.com ${G.tag} #freegames`,
  };
}
