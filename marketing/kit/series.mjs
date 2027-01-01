// The series of single-game videos. Results get compared across games, so every video
// shares one length, one ending, and the structure its genre sets. Specs supply only
// the footage and the words about the game.
import { existsSync, readdirSync } from 'node:fs';
import { REPO, json } from './env.mjs';
import { COUNT, WHERE } from './brand.mjs';
import { MOODS } from '../audio/styles.mjs';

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
const ENDING = { head: 'Free. No ads.', sub: `${COUNT} games ${WHERE}` };

/**
 * Where a series shows its games. The Apple Watch app has its own short list of games, so its
 * videos leave out the size of the catalog and show only the App Store. Videos of the home screen
 * widget leave out the size too, run as one walkthrough, and show only the App Store when a watch is in them. iPad videos keep the size and show only the App Store.
 */
export const EDITIONS = {
  app: { end: ENDING, post: (name) => `Play ${name} free at zolvery.com`, tag: '#freegames' },
  watch: { end: { head: ENDING.head, sub: 'Quick games on your Apple Watch' }, post: (name) => `Play ${name} free on Apple Watch with Zolvery.`, tag: '#applewatch', stores: 'ios' },
  widget: { end: { head: ENDING.head, sub: 'Games for your home screen' }, post: (name) => `Play ${name} free on your home screen with Zolvery.`, tag: '#widgets', format: 'walkthrough' },
  ipad: { end: { head: ENDING.head, sub: `${COUNT} games on your iPad` }, post: (name) => `Play ${name} free on iPad with Zolvery.`, tag: '#ipadgames', stores: 'ios' },
};

// `mood` names a group of music styles in audio/styles.mjs. `also` gives games with a listing tag another mood,
// and `may` lists further moods a spec can ask for.
const GENRES = {
  board: { group: 'board', format: 'walkthrough', tag: '#boardgames', mood: 'stately', also: { historical: 'folk', original: 'playful' }, may: ['ancient', 'sneaky'] },
  logic: { group: 'puzzles', format: 'playalong', tag: '#puzzlegame', mood: 'thoughtful', also: { relaxing: 'gentle' }, may: ['sneaky', 'playful'] },
  cards: { group: 'cards', format: 'highlights', tag: '#cardgames', mood: 'lounge', also: { bluffing: 'sneaky', 'social-deduction': 'sneaky' } },
  dice: { group: 'cards', format: 'highlights', tag: '#dicegame', mood: 'lounge', may: ['sneaky'] },
  word: { group: 'words', format: 'walkthrough', tag: '#wordgames', mood: 'playful', may: ['thoughtful', 'gentle'] },
  trivia: { group: 'words', format: 'playalong', tag: '#trivia', mood: 'lounge', may: ['playful'] },
  sports: { group: 'sports-party', format: 'highlights', tag: '#sportsgames', mood: 'driving', also: { arcade: 'driving', aiming: 'festive' } },
  party: { group: 'sports-party', format: 'walkthrough', tag: '#partygames', mood: 'festive', also: { 'social-deduction': 'sneaky', bluffing: 'sneaky' } },
};
export const GROUPS = [...new Set(Object.values(GENRES).map((g) => g.group))];

let all;
/** Every game in the checkout with its category and mood, read from games/<slug>/listing.json. */
function listings() {
  all ??= readdirSync(`${REPO}/games`).filter((s) => existsSync(`${REPO}/games/${s}/game.tsx`)).sort().map((slug) => {
    const f = `${REPO}/games/${slug}/listing.json`;
    const { category = 'board', tags = [] } = existsSync(f) ? json(f) : {};
    const G = genre(category);
    return { slug, category, mood: Object.entries(G.also ?? {}).find(([t]) => tags.includes(t))?.[1] ?? G.mood };
  });
  return all;
}
const genre = (category) => GENRES[category] ?? GENRES.board;

/** The games of a group, or of a category, that belong in the series. */
export const members = (key, value) => listings().filter((g) => !SKIP.includes(g.slug) && !LATER.includes(g.slug) && (key === 'group' ? genre(g.category).group : g.category) === value).map((g) => g.slug);

/** What the series fixes for one game. `asked` is a mood the spec asks for. */
export function series(slug, name, asked, on = 'app') {
  const E = EDITIONS[on];
  const { category, mood: usual } = listings().find((g) => g.slug === slug) ?? { category: 'board', mood: GENRES.board.mood };
  const G = genre(category), allowed = [...new Set([G.mood, ...Object.values(G.also ?? {}), ...(G.may ?? [])])];
  if (asked && !allowed.includes(asked)) throw new Error(`${slug}: ${category} games take the mood ${allowed.join(', ')}`);
  const mood = asked ?? usual, music = MOODS[mood];
  // Neighbors in a category that share a mood take turns through its music.
  const k = Math.max(0, listings().filter((g) => g.category === category && (g.mood === mood || mood !== usual) && !SKIP.includes(g.slug)).findIndex((g) => g.slug === slug));
  return {
    category, group: G.group, format: E.format ?? G.format, ...FORMATS[E.format ?? G.format],
    music: { style: music[k % music.length], seconds: BODY },
    post: (text) => `${text.trim()} ${E.post(name)} ${G.tag} ${E.tag}`,
  };
}
