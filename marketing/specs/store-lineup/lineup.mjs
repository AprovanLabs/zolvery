// What both stores show, in what order, under which headlines. scenes.ts records the moments.
import { COUNT, lineup } from '../../compose/index.mjs';

// `timing` cuts each take: `from` and `to` fit a stretch to its scene, in seconds or marks.
export const scenes = {
  catalog: { head: `${COUNT} games, from solitaire to hockey`, alt: `Zolvery's list of ${COUNT} games, with search and categories such as Board, Logic, Cards, and Word` },
  hockey: { slug: 'hockey', head: `${COUNT} games in one app`, timing: { from: 0 } },
  ur: { slug: 'royal-game-of-ur', head: 'This board is 4,500 years old', timing: { from: 0.2, to: 3.7 },
    alt: 'A game of Royal Game of Ur between two players, with pieces on the board and the roll below' },
  spellfoot: { slug: 'spellfoot', head: 'Spell words to cross the valley', timing: { from: 0.1, to: 3.6 },
    alt: 'Spellfoot, with the word CRANE traced through a grid of letters around a pond' },
  slybrook: { slug: 'slybrook', head: 'Steer the river toward your fields', timing: { from: 0.1, to: 3.6 },
    alt: 'Slybrook, where a river winds through gates on a map and past three of your fields' },
  basketball: { slug: 'basketball', head: 'Time your shot to sink a three', timing: { from: 0 },
    alt: 'Three-on-three Basketball seen from above, with the shot meter filling for a three-point shot' },
  cabbage: { slug: 'cabbage-watch', head: 'Keep the goats off the cabbages', timing: { from: 0.2, to: 'charge+1.8' },
    alt: 'A Cabbage Watch puzzle where gardeners block the paths goats take to the cabbages' },
  charades: { slug: 'charades', head: 'Act it out while your team guesses', timing: { from: 0 },
    alt: 'A Charades card that says Sleepwalking, with a timer and Pass and Got it buttons' },
  friend: { slug: 'four-in-a-row', head: 'Play a friend one move at a time', timing: { from: 0.2, to: 'reply+1' } },
  chat: { head: 'Play a friend right in your chat' },
  shared: { slug: 'gullmarch', head: 'Take turns on one phone', alt: 'Three players sharing one phone in Gullmarch, each holding territories on the map' },
  turns: { head: 'See which games are waiting on you', alt: 'A list of games with friends, showing which ones are waiting for your turn' },
};

// 120 bpm, so two beats make a second. 54 beats and the end card come to 29.6 seconds.
// Ur runs from 3 to 6.5 seconds, across the App Store's poster frame at 5.
const preview = (last = {}) => ({ music: 'kitchen-table', transition: 'push', scenes: [
  { shot: 'hockey', beats: 6 },
  { shot: 'ur', beats: 7 },
  { shot: 'spellfoot', beats: 7 },
  { shot: 'slybrook', beats: 7 },
  { shot: 'basketball', beats: 6 },
  { shot: 'cabbage', beats: 7 },
  { shot: 'charades', beats: 6 },
  { shot: 'friend', beats: 8, ...last },
] });

const STORES = {
  google: {
    screenshots: ['catalog', 'ur', 'spellfoot', 'basketball', 'slybrook', 'charades', 'shared', 'turns'],
    preview: preview(),
  },
  // The iOS app draws its catalog and turn list natively, and the last scene plays in Messages.
  apple: {
    screenshots: ['catalog', 'chat', 'ur', 'spellfoot', 'basketball', 'slybrook', 'charades', 'cabbage', 'shared', 'turns'],
    preview: preview({ head: scenes.chat.head }),
    native: ['catalog', 'chat', 'turns', 'friend'],
  },
};

/**
 * Captures, screenshots, and the preview for one store. `device` maps scene names to device
 * captures. Any other scene named there uses its device capture in place of the recorded one.
 */
export function storeLineup(store, device = {}) {
  const { native = [], ...plan } = STORES[store];
  const lacking = native.filter((n) => !device[n]);
  if (lacking.length) throw new Error(`The ${store} lineup needs device captures for ${lacking.join(', ')}`);
  return lineup(store, { scenes, ...plan, device });
}
