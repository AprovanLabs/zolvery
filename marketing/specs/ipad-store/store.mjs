// App Store screenshots and app preview for iPad, all in landscape. scenes.ts records the games.
// `pnpm marketing shots ipad-store` lists the native screens to capture.
// `pnpm marketing render ipad-store --captures <dir>` renders them all.
import { COUNT, captured, lineup, sceneTake, storefront } from '../../compose/index.mjs';
import { IMESSAGE, nativeCaptures } from '../store-lineup/native.mjs';

const LEAD = `${COUNT} games in one app`;

const scenes = {
  catalog: { head: LEAD },
  football: { slug: 'american-football', head: 'Draw up a play, then throw the pass', timing: { seg: [[0.15, 'snap', 1.1], ['throw-0.7', 'end+0.7']] } },
  clover: { slug: 'cloverknot', head: 'Build one crossword with a friend', timing: { from: 'go', to: 'go+4.4' } },
  easel: { slug: 'from-the-easel', head: 'Find where the painter was standing', timing: { from: 0, to: 'end' } },
  gems: { slug: 'gemcount', head: 'Spell MAPLE to collect gems marked 5', timing: { from: 's0', to: 's0+4.2' } },
  thorns: { slug: 'thornstop', head: 'Stop the brambles before they spread', timing: { from: 0, to: 'end' } },
  orchard: { slug: 'before-the-orchard', head: 'Did the woods or the river come first?', timing: { seg: [[0.1, 'run'], ['e0', 'e0+0.7'], ['e1', 'e1+0.9'], ['e2', 'e2+0.9'], ['done', 'end']] } },
  thief: { slug: 'chalk-wake', head: 'Trace the thief back through the harbor' },
  crowd: { slug: 'thin-crowd', head: 'Each miss counts the shared letters', timing: { seg: [['s1+1.2', 's1+3.6'], ['s2+0.9', 's2+3.2']] } },
  scramble: { slug: 'scrambleford', head: 'Explore the map and grow your towns', timing: { from: 0.1, to: 'reply+0.4' } },
  shared: { slug: 'chinese-checkers', head: 'Pass one iPad around the table' },
  friend: { head: 'Play a friend right in your chat' },
  turns: { head: 'See which games are waiting on you' },
};

// Captures from a 13-inch simulator, named as `<screen>-landscape.png`.
const base = nativeCaptures({
  catalog: ['cloverknot', 'american-football', 'from-the-easel', 'gemcount', 'scrambleford', 'before-the-orchard', 'chalk-wake', 'chinese-checkers', 'thornstop', 'thin-crowd', 'chess', 'mancala', 'backgammon', 'sudoku'],
  turns: ['cloverknot', 'scrambleford', 'chess', 'mancala', 'backgammon'],
  picker: ['cloverknot', 'mancala', 'four-in-a-row', 'chess', 'color-claim', 'checkers', 'backgammon'],
  bubbles: ['chat1', 'chat2', 'pv-color-claim'],
  board: { take: sceneTake('ipad', 'clover'), from: 0.2, at: 2.6, cover: true },
});
const file = (name) => `${name}-landscape`;
const native = {
  catalog: { ...base.catalog, file: file('home'), optional: true, show: 'Games tab with the featured carousel in view. Without it, the first game leads the set.' },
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

// The home screen leads once it is captured. Until then Cloverknot carries its headline and
// Harbor Thief fills the tenth place. The board open over the conversation stands for Messages.
const games = ['football', 'easel', 'gems', { shot: 'friend', name: 'chat' }, 'scramble', 'orchard'];
const rest = ['shared', { shot: 'turns', crop: CROP.turns }];
const screenshots = captured(native.catalog.file)
  ? ['catalog', 'clover', ...games, ...rest]
  : [{ shot: 'clover', head: LEAD }, ...games, 'thief', ...rest];

const set = lineup('ipad', {
  scenes,
  device: native,
  screenshots,
  // 120 bpm, so two beats make a second. Cloverknot runs across the poster frame at 5 seconds.
  preview: { music: 'kitchen-table', transition: 'push', scenes: [
    { shot: 'football', beats: 7, head: LEAD },
    { shot: 'clover', beats: 7 },
    { shot: 'easel', beats: 7 },
    { shot: 'gems', beats: 7 },
    { shot: 'thorns', beats: 6 },
    { shot: 'crowd', beats: 6 },
    { shot: 'orchard', beats: 7 },
    { shot: 'scramble', beats: 7 },
  ] },
});

export const { stills, videos, device } = storefront({ store: 'ipad', ...set, captures: { ...native, ...set.captures }, imessage });
