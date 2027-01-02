// The moments the iPad App Store set and the iPad posts show, played from the takes of each
// game's own video. store.mjs gives them their headlines and order.
import type { Shelves } from 'zolvery/browse';
import { homeScene, scenes, sharedScene, takeScene, type Scene } from 'kit';
import { PLAYER } from '../store-lineup/scenes';
import football from '../games/american-football';
import orchard from '../games/before-the-orchard';
import clover from '../games/cloverknot';
import easel from '../games/from-the-easel';
import gems from '../games/gemcount';
import scramble from '../games/scrambleford';
import crowd from '../games/thin-crowd';
import thorns from '../games/thornstop';

// The home page shows the games of this set beside a few familiar ones, on a day that features
// crossword or word games among varied collections.
const FIRST = ['gemcount', 'from-the-easel', 'before-the-orchard', 'thin-crowd', 'chalk-wake', 'thornstop', 'cloverknot', 'scrambleford', 'american-football', 'sudoku', 'chinese-checkers', 'chess', 'crossword', 'backgammon', 'mancala', 'hearts', 'klondike-solitaire', 'crowflight', 'royal-game-of-ur', 'checkers', 'yacht-dice', 'spades'];
const WORDS = ['word-building', 'crosswords', 'word-guessing', 'word-links'];
const TAGS = [...WORDS, 'deduction', 'territory', 'capture', 'geography', 'planning', 'paths', 'grid-logic', 'race', 'solitaire', 'trick-taking', 'aiming'];
const liked = (s: Shelves, from: number, to: number, tags = TAGS) => s.spots.slice(from, to).filter((x) => tags.includes(x.tag)).length;

const all: Record<string, Scene> = {
  home: homeScene({ first: FIRST, score: (s) => (s.lead?.slug === 'crossword' ? 6 : 0) + (liked(s, 0, 2, WORDS) ? 3 : 0) + 2 * liked(s, 0, 3) + liked(s, 3, 6) }),
  football: takeScene('american-football', football.takes.a, { at: 1.7 }),
  clover: takeScene('cloverknot', clover.takes.a, { at: 2.6 }),
  easel: takeScene('from-the-easel', easel.takes.a, { at: 3.3 }),
  gems: takeScene('gemcount', gems.takes.main, { at: 's0+2.6' }),
  thorns: takeScene('thornstop', thorns.takes.a, { still: false }),
  orchard: takeScene('before-the-orchard', orchard.takes.b),
  crowd: takeScene('thin-crowd', crowd.takes.main, { at: 's1+4.4' }),
  scramble: takeScene('scrambleford', scramble.takes.b, { at: 'm0+0.3' }),
  shared: sharedScene('chinese-checkers', { seed: 5 }, ['Maya', 'Theo', 'Priya'], 40),
};

// The same moments on an iPad mini, where a game fills more of the screen, for the posts in specs/ipad.
const stills = (...names: string[]) => Object.fromEntries(names.map((k) => [k, { still: all[k].still, root: all[k].root }]));

export const takes = {
  ...scenes(all, PLAYER, ['ipad']),
  ...scenes(stills('easel', 'shared'), PLAYER, ['ipad-mini']),
  ...scenes(stills('home', 'football', 'gems', 'crowd'), PLAYER, ['ipad-mini-portrait']),
};
