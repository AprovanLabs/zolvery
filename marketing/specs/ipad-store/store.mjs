// App Store screenshots and app preview for iPad, all in landscape. scenes.ts records the games.
// `pnpm marketing shots ipad-store` lists the native screens to capture.
// `pnpm marketing render ipad-store --captures <dir>` renders them all.
import { COUNT, lineup, sceneTake, storefront } from '../../compose/index.mjs';
import { IMESSAGE, nativeCaptures } from '../store-lineup/native.mjs';

const LEAD = `${COUNT} games in one app`;

const scenes = {
  football: { slug: 'american-football', head: 'Draw up a play, then throw the pass', timing: { seg: [[0.15, 'snap', 1.1], ['throw-0.7', 'end+0.7']] } },
  clover: { slug: 'cloverknot', head: 'Build one crossword with a friend', timing: { from: 'go', to: 'go+4.4' } },
  easel: { slug: 'from-the-easel', head: 'Find where the painter was standing', timing: { from: 0, to: 'end' } },
  gems: { slug: 'gemcount', head: 'Spell MAPLE to collect gems marked 5', timing: { from: 's0', to: 's0+4.2' } },
  tide: { slug: 'cocklewalk', head: 'Grab the shells before the tide comes in', timing: { from: 0, to: 'end' } },
  orchard: { slug: 'before-the-orchard', head: 'Did the woods or the river come first?', timing: { seg: [[0.1, 'run'], ['e0', 'e0+0.7'], ['e1', 'e1+0.9'], ['e2', 'e2+0.9'], ['done', 'end']] } },
  thief: { slug: 'chalk-wake', head: "Trace the thief back through the harbor" },
  crowd: { slug: 'thin-crowd', head: 'Each miss counts the shared letters', timing: { seg: [['s1+1.2', 's1+3.6'], ['s2+0.9', 's2+3.2']] } },
  scramble: { slug: 'scrambleford', head: 'Explore the map and grow your towns', timing: { from: 0.1, to: 'reply+0.4' } },
  shared: { slug: 'chinese-checkers', head: 'Pass one iPad around the table' },
  chat: { head: 'Play a friend right in your chat' },
  turns: { head: 'See which games are waiting on you' },
};

const native = nativeCaptures({
  turns: ['cloverknot', 'scrambleford', 'chess', 'mancala', 'backgammon'],
  picker: ['cloverknot', 'mancala', 'four-in-a-row', 'chess', 'color-claim', 'checkers', 'backgammon'],
  bubbles: ['chat1', 'chat2', 'pv-color-claim'],
  board: { take: sceneTake('ipad', 'clover'), from: 0.2, at: 2.6, cover: true },
  plays: 'a game board',
});

const set = lineup('ipad', {
  scenes,
  device: native,
  // No home screen yet. When one leads this list, give it LEAD, return Cloverknot to 'clover', and drop one shot.
  screenshots: [{ shot: 'clover', head: LEAD }, 'football', 'easel', 'gems', 'chat', 'scramble', 'orchard', 'thief', 'shared', 'turns'],
  // 120 bpm, so two beats make a second. Cloverknot runs across the poster frame at 5 seconds.
  preview: { music: 'kitchen-table', transition: 'push', scenes: [
    { shot: 'football', beats: 7, head: LEAD },
    { shot: 'clover', beats: 7 },
    { shot: 'easel', beats: 7 },
    { shot: 'gems', beats: 7 },
    { shot: 'tide', beats: 6 },
    { shot: 'crowd', beats: 6 },
    { shot: 'orchard', beats: 7 },
    { shot: 'scramble', beats: 7 },
  ] },
});

export const { stills, videos, device } = storefront({ store: 'ipad', ...set, captures: { ...native, ...set.captures }, imessage: IMESSAGE });
