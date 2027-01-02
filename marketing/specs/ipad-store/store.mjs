// App Store screenshots and app preview for iPad, all in landscape. scenes.ts records the games.
// `pnpm marketing shots ipad-store` lists the native screens to capture.
// `pnpm marketing render ipad-store --captures <dir>` renders them all.
import { COUNT, lineup, sceneTake, storefront } from '../../compose/index.mjs';
import { IMESSAGE, nativeCaptures } from '../store-lineup/native.mjs';

const LEAD = `${COUNT} games on your iPad`;
const HOME = { from: 0.2, to: 'turn+2.2' };

const scenes = {
  home: { head: LEAD, timing: HOME },
  upright: { head: 'Hold your iPad sideways or upright', timing: HOME },
  gull: { slug: 'gullmarch', head: 'March your army across rivers and mountains', timing: { from: 0.1, to: 'm2+0.6' } },
  football: { slug: 'american-football', head: 'Draw up a play, then throw the pass', timing: { seg: [[0.15, 'snap', 1.1], ['throw-0.7', 'end+0.7']] } },
  clover: { slug: 'cloverknot', head: 'Build one crossword with a friend', timing: { from: 'go', to: 'go+4.4' } },
  mill: { slug: 'mill-without-a-river', head: 'The river has to flow past the mill wheel', timing: { from: 0, to: 'end' } },
  gems: { slug: 'gemcount', head: 'Spell MAPLE to collect gems marked 5', timing: { from: 's0', to: 's0+4.2' } },
  thorns: { slug: 'thornstop', head: 'Stop the brambles before they spread', timing: { from: 0, to: 'end' } },
  orchard: { slug: 'before-the-orchard', head: 'Did the woods or the river come first?', timing: { seg: [[0.1, 'run'], ['e0', 'e0+0.7'], ['e1', 'e1+0.9'], ['e2', 'e2+0.9'], ['done', 'end']] } },
  shared: { slug: 'chinese-checkers', head: 'Pass one iPad around the table' },
  friend: { head: 'Play a friend right in your chat' },
  turns: { head: 'See which games are waiting on you' },
};

// Captures from a 13-inch simulator, named as `<screen>-landscape.png`.
const base = nativeCaptures({
  turns: ['cloverknot', 'gullmarch', 'chess', 'mancala', 'backgammon'],
  picker: ['cloverknot', 'mancala', 'four-in-a-row', 'chess', 'color-claim', 'checkers', 'backgammon'],
  bubbles: ['chat1', 'chat2', 'pv-color-claim'],
  board: { take: sceneTake('ipad', 'clover'), from: 0.2, at: 2.6, cover: true },
});
const file = (name) => `${name}-landscape`;
const native = {
  turns: { ...base.turns, file: file('turns') },
  chat: { ...base.chat, file: file('imessage-thread') },
  friend: { ...base.friend, file: file('imessage-board'), show: 'Messages: a game board open over a made-up conversation. No phone numbers.' },
  'chat-picker': { ...base['chat-picker'], file: file('imessage-picker') },
};

// Messages and the turn list leave much of a 13-inch screen empty, so these show the busy part
// larger. `near` keeps the screen's shape.
const near = (x, y, k) => [x, y, k, k];
const CROP = { thread: near(0.47, 0.025, 0.53), picker: [0.15, 0.305, 0.32, 0.695], board: [0.12, 0.31, 0.38, 0.56], turns: near(0.16, 0.02, 0.68) };
const imessage = IMESSAGE.filter((s) => native[s.shot]).map((s) => ({ ...s, crop: CROP[s.name] }));

// The board open over the conversation stands for Messages in the main set.
// A word game is the first one played.
const screenshots = ['home', 'clover', 'mill', 'gull', 'gems', { shot: 'friend', name: 'chat' }, 'football', 'orchard', 'shared', { shot: 'turns', crop: CROP.turns }];

const set = lineup('ipad', {
  scenes,
  device: native,
  screenshots,
  // 120 bpm, so two beats make a second. It opens on word games, and Cloverknot runs across the poster frame at 5 seconds.
  preview: { music: 'kitchen-table', transition: 'push', end: { head: LEAD, sub: 'Play on your own or with friends. No ads.' }, scenes: [
    { shot: 'gems', beats: 7, head: LEAD },
    { shot: 'clover', beats: 7 },
    { shot: 'mill', beats: 7 },
    { shot: 'gull', beats: 7 },
    { shot: 'football', beats: 7 },
    { shot: 'orchard', beats: 6 },
    { shot: 'thorns', beats: 6 },
    { shot: 'home', beats: 7, head: scenes.upright.head, beside: 'upright' },
  ] },
});

// The closing pair shows the home screen on the same iPad held upright.
const captures = { ...native, ...set.captures, upright: { ...set.captures.upright, take: sceneTake('ipad-portrait', 'home') } };
export const { stills, videos, device } = storefront({ store: 'ipad', ...set, captures, imessage });
