// The moments the iPad App Store set, the iPad trailer, and the iPad posts show, played from the
// takes of each game's own video. store.mjs gives them their headlines and order.
import { scenes, sharedScene, takeScene, type Scene } from 'kit';
import { home } from '../store-lineup/home';
import { PLAYER } from '../store-lineup/scenes';
import football from '../games/american-football';
import orchard from '../games/before-the-orchard';
import clover from '../games/cloverknot';
import gems from '../games/gemcount';
import { same as gull } from '../games/gullmarch';
import mill from '../games/mill-without-a-river';
import crowd from '../games/thin-crowd';
import thorns from '../games/thornstop';

// The home page shows the games of this set beside a few familiar ones.
const FIRST = ['gemcount', 'gullmarch', 'before-the-orchard', 'thin-crowd', 'mill-without-a-river', 'chalk-wake', 'thornstop', 'cloverknot', 'american-football', 'sudoku', 'chinese-checkers', 'chess', 'crossword', 'backgammon', 'mancala', 'hearts', 'klondike-solitaire', 'crowflight', 'royal-game-of-ur', 'checkers', 'yacht-dice', 'spades'];

const all: Record<string, Scene> = {
  home: home(FIRST),
  // Three players on a wide map, late enough that most of it is taken.
  gull: takeScene('gullmarch', gull(139, 25, 3, { open: { count: 3, settings: { land: 'mainland' } } }), { at: 'm1+0.8' }),
  football: takeScene('american-football', football.takes.a, { at: 1.7 }),
  clover: takeScene('cloverknot', clover.takes.a, { at: 2.6 }),
  mill: takeScene('mill-without-a-river', mill.takes.a),
  gems: takeScene('gemcount', gems.takes.main, { at: 's0+2.6' }),
  thorns: takeScene('thornstop', thorns.takes.a, { still: false }),
  orchard: takeScene('before-the-orchard', orchard.takes.b),
  crowd: takeScene('thin-crowd', crowd.takes.main, { at: 's1+4.4' }),
  shared: sharedScene('chinese-checkers', { seed: 5 }, ['Maya', 'Theo', 'Priya'], 40),
};

// The same moments on an iPad mini, where a game fills more of the screen, for the trailer and posts in specs/ipad.
const only = (kind: 'still' | 'film', ...names: string[]) => Object.fromEntries(names.map((k) => [k, { [kind]: all[k][kind], root: all[k].root }]));

export const takes = {
  ...scenes(all, PLAYER, ['ipad']),
  ...scenes(only('film', 'home'), PLAYER, ['ipad-portrait']),
  ...scenes({ ...only('still', 'shared'), ...only('film', 'home', 'gull', 'clover', 'orchard', 'crowd') }, PLAYER, ['ipad-mini']),
  ...scenes({ ...only('still', 'home', 'football', 'crowd'), ...only('film', 'football', 'thorns'), gems: all.gems, mill: all.mill }, PLAYER, ['ipad-mini-portrait']),
};
